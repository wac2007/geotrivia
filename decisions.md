# Geotrivia: decisions log

This was built unattended in one session, from a one-shot brief. Every choice a human would normally have been asked about is recorded here, with the reason for it and what it would take to change it.

## The brief, and how each point was met

| Ask | What was built |
|---|---|
| Guess a country's flag, capital and population | Modes **Flags**, **Capitals**, **Population** |
| Answer by typing or by choosing images | **Pick from 4** (flag questions show 4 flag *images*) or **Type it** (free text, forgiving matching) |
| Suggestions for more things to guess | Two implemented: **Currencies** and **Mixed**. More ideas listed below |
| Runs in the browser, any framework | Plain HTML, CSS and ES-module JS, with no framework and no build step |
| Simple but modern layout, quick start | One screen: name, mode card, answer style, **Start** (or press Enter). The last name and mode are remembered |
| Lightweight database for countries and player names | PostgreSQL 17 (alpine), seeded with 214 countries |
| NestJS as the API between database and frontend | NestJS 12 API, the only component that talks to the database |
| Every part in its own container | `db`, `api` and `web` are separate services in `docker-compose.yml` |
| Green palette, named "Geotrivia" | A forest, emerald, mint and lime palette, and the name in the header, title and favicon |

## Architecture

```
browser ──► web (nginx :80, published on :8080)
              ├── /            static files + /flags/*.svg
              └── /api/*  ───► api (NestJS :3000) ───► db (Postgres :5432)
```

- **One origin.** nginx serves the page and proxies `/api`, so the browser never calls the API on a different origin. No CORS setup is needed, and the API and database publish no ports on the host.
- **Start order.** Compose waits for health checks: `db` (`pg_isready`), then `api` (`/api/health`), then `web`.

## Decisions

### D1. Database: PostgreSQL alpine rather than SQLite
The brief asks for a *lightweight* database and for *everything in its own container*. SQLite is lighter, but it is a file inside the API process, so it cannot run as its own container. `postgres:17-alpine` is small (about 30 MB of RAM when idle), uses a well-known pure-JS driver (`pg`, no native build), and **seeds itself**: the scripts in `db/init/` run the first time the volume starts empty.
*Rejected:* SQLite in the API container (fails "own container"); libSQL/sqld (SQLite over HTTP, its own container, but a less familiar client protocol, more risk inside a one-hour budget).
*To change it:* only `db.service.ts` and the SQL dialect (`jsonb`, `ON CONFLICT`) would need touching.

### D2. Country data is built ahead of time, and nothing is fetched at runtime
`scripts/build-data.py` merges:
- [mledoze/countries](https://github.com/mledoze/countries) (ODbL): names, alternative spellings, capitals, regions, currencies
- [World Bank SP.POP.TOTL](https://data.worldbank.org/indicator/SP.POP.TOTL) (CC BY 4.0): most recent population figures (2025)
- [flagcdn.com](https://flagcdn.com) SVG flags, **saved into `web/public/flags/`** (3.6 MB)

Its output (`db/init/02-countries.sql` and the flags) is committed. The game therefore works offline and the same way on every run, with no third-party calls from players' browsers.
- REST Countries, the obvious source, has retired its v3 API (it now returns `version_deprecated`), so it was not used.
- Countries without a World Bank population figure or without a capital are left out, which leaves **214 of 250**. Most of those dropped are small territories.

### D3. Flags that look the same share a group
The first browser test showed a real bug. *"Which one is the flag of Saint Martin?"* offered France as one of the wrong options, but flagcdn serves the French tricolour for Saint Martin, so two options were correct.
- **Fix:** each country gets a `flag_group`, which is a hash of its SVG plus a hand-kept list of lookalikes (Chad/Romania, Monaco/Indonesia, Luxembourg/Netherlands).
  - A wrong option never shares the right answer's group.
  - A typed answer accepts any country in the same group.

### D4. The server owns questions, answers and scores
The browser receives a question **without its answer**. The API stores the open question, answer included, in `games.current` (`jsonb`), grades each submission, and adds up the score.
- The leaderboard cannot be faked by editing JavaScript in the browser.
- **Answering twice:** the score update carries `WHERE answered = $prev`, so a submitted answer counts only once. A repeated submission gets a 409 or a 400.
- **Refreshing:** fetching the next question while one is still open returns that same question, so a refresh cannot be used to swap in an easier one.

### D5. Players are identified by name only, with no login
The brief asks to store the player's name, so `POST /players` creates the player or returns the existing one with that name. Anyone who types the same name plays as that player. This is acceptable for a casual trivia game, and a login was never asked for.
*To change it:* add a password or a magic link to `players` and guard the game routes.

### D6. Grading and scoring
- **Choice:** the submitted option value must exactly equal the answer.
- **Text:** accents, case and punctuation are ignored (`&` counts as "and"). Small typos are forgiven at one edit per 6 letters, so "Untied States" passes but "Austria" does not pass for "Australia". The official name and other known spellings are accepted too ("USA", "Brasil", and so on).
- **Another country is not a typo:** if the typed text is exactly the name (or a known spelling) of another country, it is wrong, even when it is only one letter away. "Zambia" does not pass for Gambia, nor "Ireland" for Iceland, and the reverse. In capital questions the same goes for other capitals ("Kingston" does not pass for Kingstown, and the reverse). The order is:
  1. an exact match on an accepted spelling (including lookalike flags, D3) is right;
  2. an exact match on any other country (or capital) is wrong;
  3. only then is the typo tolerance applied.

  Spaces are ignored in the exact comparisons, so "Georgetown" and "George Town" still count for each other, even though each is the capital of a different country. The lists of names are built from the cached countries when the answer is graded, so nothing extra is stored per game.
- **Population (typed):** answers can be written as `45000000`, `45,000,000`, `45m`, `2.5 mil` or `1.4 billion`. A guess within **±20 %** counts as correct.
- **Population (choice):** the four options are at least 1.5× apart, so two near-equal numbers never compete.
- **Currencies are always multiple choice,** even in Type-it mode. A typed currency is too ambiguous to grade fairly ("real" or "Brazilian real", "dollar" for which country?). The start screen says so when it applies.
- **Points:**
  - 100 for a correct pick, or 150 for a correct typed answer (typing is harder).
  - A streak bonus of 20 × the current streak, capped at 5, so at most +100.
  - 10 questions per game, and no country repeats within a game.

### D7. Frontend without a framework
Three screens, a handful of event handlers, and no client-side routing: a framework plus a bundler would have added a build stage and dependencies without adding any feature.
- **Everything works from the keyboard:** Enter starts a game and goes to the next question, keys 1–4 pick an option, Enter on the results screen plays again.
- **Accessibility:**
  - The answer feedback is announced to screen readers (`aria-live`).
  - Focus moves to the next control after each step.
  - Animations stop when the system asks for reduced motion (`prefers-reduced-motion`).
  - The colour contrast follows WCAG AA in intent, but no tool measured it.

### D8. Validation is written by hand
There are only four small request bodies, so a few lines in the controller replaced `class-validator` and `class-transformer`:
- names of 1–24 characters, trimmed
- known modes and answer styles only
- integer ids
- answers of at most 100 characters

Every query uses bound parameters, and the browser builds the page with `textContent` only, so names cannot inject HTML.

### D9. Toolchain versions
- **NestJS 12** is ESM-only, so the API is an ESM project (`"type": "module"`, `NodeNext`).
- **TypeScript is pinned to 5.9** instead of 7.0. Nest relies on `emitDecoratorMetadata`, and that is proven on 5.9.
- **No Nest CLI.** Plain `tsc` builds the API and `node --test` runs the tests.
- **Node 24 (alpine)** in the API image. The unit tests run inside `docker build`, so an image with a broken answer checker cannot be built.

### D10. Database password
Following the house rule that code names variables and never holds their values, `docker-compose.yml` reads `POSTGRES_PASSWORD` from `.env` and fails with a clear message if it is missing. `.env.example` is the template. The database publishes no host port.

## Verification done
- **Unit tests** (`api/src/answers.spec.ts`, run by `npm test` and inside `docker build`): text normalisation, typo tolerance, rejecting another country or capital, population parsing, the ±20 % window, and number formatting. 8 of 8 pass.
- **End-to-end smoke test** (`scripts/smoke-test.mjs`, run against the live stack through nginx): 81 of 81 checks pass. It covers:
  - every mode in both answer styles
  - 4 distinct options per question
  - no repeated country
  - the answer never sent with the question
  - repeated "next question" calls returning the same question
  - an answer submitted twice counting once
  - errors on bad input (400/404)
  - the leaderboard
- **Manual browser playthrough** on Chrome desktop:
  - start screen, flag-image question, typed population game through to the results screen and per-mode leaderboard
  - no console errors
  - this playthrough found the Saint Martin bug described in D3

## Not done, or known limits
- **Phone layout:** it is responsive (breakpoints at 860 px and 480 px), but it was only checked in the CSS. The browser window used for testing could not be resized to phone width.
- **Old games:** finished games are kept indefinitely, which is fine at hobby scale.
- **Country cache:** the API holds the country list in memory, so a re-seed needs an API restart. The data only changes when the data script is run again.
- **Alt text:** flag *options* use the alt text "Flag option N", because naming the country would give the answer away. The flag-choice question is therefore visual-only for screen-reader users, while every other mode works with a screen reader.
- **Populations:** these are World Bank figures, which can differ from other sources (for example, Moldova's excludes Transnistria).

## More things to guess (suggestions)
1. **Neighbours:** "Which country borders Bolivia?" (mledoze has `borders`, a cheap addition)
2. **Higher or lower:** two countries, pick the more populous; quick, addictive rounds
3. **Map silhouettes:** guess the country from its outline (Natural Earth shapes)
4. **Continent or region** (already in the database: `region`, `subregion`)
5. **Languages:** "Where is Amharic an official language?"
6. **Area:** biggest of 4, or a typed estimate like the population mode
7. **Reverse capital:** "Which country's capital is Ouagadougou?"
8. **Timed and daily modes:** a countdown per question, and a shared daily set of 10 for fair competition between friends
