# Geotrivia

A geography trivia game. Guess **flags**, **capitals**, **populations** and **currencies** of 214 countries, either by picking from 4 options (flag questions use images) or by typing the answer.

Built with plain JS (served by nginx), a NestJS API and PostgreSQL, each in its own container. See [decisions.md](decisions.md) for why things are the way they are.

## Run it

Requires Docker with Compose.

```bash
echo "POSTGRES_PASSWORD=$(openssl rand -hex 16)" > .env
docker compose up --build -d
```

Open http://localhost:8080. To use another port, set `WEB_PORT` in `.env`.

The database seeds itself on the first start. To reset all players and scores:

```bash
docker compose down -v && docker compose up -d
```

If you change `POSTGRES_PASSWORD` after the first start, run that reset as well, because the existing volume keeps the old password.

## Test

```bash
cd api && npm install && npm test          # unit tests (they also run inside docker build)
node scripts/smoke-test.mjs                # end-to-end, against the running stack
```

The API unit tests also run in CI (GitHub Actions) on every pull request and on pushes to `main`.

## Refresh the country data

```bash
python3 scripts/build-data.py
```

This rewrites `db/init/02-countries.sql` and downloads any missing flags into `web/public/flags/`. Afterwards, reset the database with the commands above.

## Layout

```
api/        NestJS API: game logic, answer checking, leaderboard
db/init/    schema + generated country seed (runs on first DB start)
web/        nginx config + static frontend (index.html, app.js, styles.css, flags/)
scripts/    data builder and end-to-end smoke test
```

## API

| Method | Path | Body | Purpose |
|---|---|---|---|
| GET | `/api/health` | | Liveness |
| POST | `/api/players` | `{ name }` | Create or fetch a player by name; returns best score |
| POST | `/api/games` | `{ playerId, mode, input }` | Start a 10-question game. `mode`: flag, capital, population, currency, mixed. `input`: choice, typing |
| POST | `/api/games/:id/next` | | The open question (without its answer) |
| POST | `/api/games/:id/answer` | `{ answer }` | Grade the answer; returns correctness, the answer, points and score |
| GET | `/api/leaderboard?mode=` | | Top 10 finished games |
