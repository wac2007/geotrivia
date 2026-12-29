import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DbService } from './db.service.js';
import { formatPopulation, matchesText, parsePopulation, populationClose } from './answers.js';

export const KINDS = ['flag', 'capital', 'population', 'currency'] as const;
export const MODES = [...KINDS, 'mixed'] as const;
export const INPUTS = ['choice', 'typing'] as const;
export const QUESTIONS_PER_GAME = 10;

type Kind = (typeof KINDS)[number];
export type Mode = (typeof MODES)[number];
export type Input = (typeof INPUTS)[number];

interface Country {
  code: string;
  name: string;
  capital: string;
  population: number;
  region: string;
  currency: string | null;
  alt_names: string;
  flag_group: string;
}

interface Option { value: string; label?: string; flag?: string }

/** What the browser sees. */
interface Question {
  index: number;
  total: number;
  kind: Kind;
  prompt: string;
  flag?: string;
  answerType: 'choice' | 'text' | 'number';
  options?: Option[];
}

/** What only the server sees: how to grade, and what to reveal afterwards. */
interface Answer {
  value?: string;
  accepted?: string[];
  population?: number;
  reveal: { label: string; flag?: string };
}

interface Current { used: string[]; open: boolean; question: Question; answer: Answer }

interface GameRow {
  id: number;
  mode: Mode;
  input: Input;
  score: number;
  answered: number;
  correct: number;
  streak: number;
  current: Current | null;
  finished_at: Date | null;
}

/** Official name plus every alternative spelling accepted when typing it. */
const countryNames = (c: Country) => [c.name, ...c.alt_names.split('|').filter(Boolean)];

const pick = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)];
const shuffle = <T>(items: T[]): T[] => items
  .map((item) => ({ item, key: Math.random() }))
  .sort((a, b) => a.key - b.key)
  .map(({ item }) => item);

/** Up to `count` other countries whose `distinct` value differs from the answer and from each other. */
function distractors(answer: Country, all: Country[], count: number, distinct: (a: Country, b: Country) => boolean) {
  const chosen: Country[] = [];
  for (const c of shuffle(all.filter((c) => c.code !== answer.code))) {
    if ([answer, ...chosen].every((other) => distinct(c, other))) chosen.push(c);
    if (chosen.length === count) break;
  }
  return chosen;
}

@Injectable()
export class GameService {
  private countries?: Promise<Country[]>;

  constructor(private readonly db: DbService) {}

  /** Country data is static, so it is read once and kept in memory. */
  private allCountries(): Promise<Country[]> {
    this.countries ??= this.db.query<Country>('SELECT * FROM countries').catch((err) => {
      this.countries = undefined; // retry on the next request instead of caching the failure
      throw err;
    });
    return this.countries;
  }

  /** Every name a typed answer of this kind could mean: typing another one exactly is wrong, however close it is. */
  private async knownNames(kind: Kind): Promise<string[]> {
    const all = await this.allCountries();
    return kind === 'capital' ? all.map((c) => c.capital) : all.flatMap(countryNames);
  }

  async upsertPlayer(name: string) {
    const [player] = await this.db.query<{ id: number; name: string }>(
      `INSERT INTO players (name) VALUES ($1)
       ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, name`,
      [name],
    );
    const [stats] = await this.db.query<{ best: number | null; games: number }>(
      `SELECT MAX(score) AS best, COUNT(*)::int AS games FROM games
       WHERE player_id = $1 AND finished_at IS NOT NULL`,
      [player.id],
    );
    return { ...player, best: stats.best ?? 0, games: stats.games };
  }

  async startGame(playerId: number, mode: Mode, input: Input) {
    const rows = await this.db.query<{ id: number }>(
      `INSERT INTO games (player_id, mode, input)
       SELECT id, $2, $3 FROM players WHERE id = $1 RETURNING id`,
      [playerId, mode, input],
    );
    if (!rows.length) throw new NotFoundException('Unknown player');
    return { id: rows[0].id, total: QUESTIONS_PER_GAME };
  }

  private async game(id: number): Promise<GameRow> {
    const [game] = await this.db.query<GameRow>('SELECT * FROM games WHERE id = $1', [id]);
    if (!game) throw new NotFoundException('Unknown game');
    return game;
  }

  /** Returns the open question, creating one if none is open. Safe to call twice (page refresh). */
  async nextQuestion(id: number): Promise<Question> {
    const game = await this.game(id);
    if (game.finished_at) throw new BadRequestException('Game is over');
    if (game.current?.open) return game.current.question;

    const used = game.current?.used ?? [];
    const kind: Kind = game.mode === 'mixed' ? pick(KINDS) : game.mode;
    const { question, answer, code } = this.buildQuestion(kind, game.input, used, await this.allCountries());
    question.index = game.answered + 1;
    const current: Current = { used: [...used, code], open: true, question, answer };

    const updated = await this.db.query(
      `UPDATE games SET current = $2
       WHERE id = $1 AND (current IS NULL OR NOT (current->>'open')::boolean) RETURNING id`,
      [id, current],
    );
    // Lost a race with a concurrent call: serve the question that call stored.
    return updated.length ? question : (await this.game(id)).current!.question;
  }

  private buildQuestion(kind: Kind, input: Input, used: string[], all: Country[]) {
    const pool = all.filter((c) => !used.includes(c.code) && (kind !== 'currency' || c.currency));
    const c = pick(pool);
    const base = { index: 0, total: QUESTIONS_PER_GAME, kind };
    const typing = input === 'typing';
    let question: Question;
    let answer: Answer;

    switch (kind) {
      case 'flag':
        // Any country flying the same (or a lookalike) flag counts as a right typed answer.
        answer = {
          value: c.code,
          accepted: all.filter((o) => o.flag_group === c.flag_group).flatMap(countryNames),
          reveal: { label: c.name, flag: c.code },
        };
        question = typing
          ? { ...base, prompt: 'Which country does this flag belong to?', flag: c.code, answerType: 'text' }
          : {
              ...base,
              prompt: `Which one is the flag of ${c.name}?`,
              answerType: 'choice',
              options: shuffle([c, ...distractors(c, all, 3, (a, b) => a.flag_group !== b.flag_group)]).map((o) => ({ value: o.code, flag: o.code })),
            };
        break;

      case 'capital':
        answer = { value: c.capital, accepted: [c.capital], reveal: { label: c.capital, flag: c.code } };
        question = {
          ...base,
          prompt: `What is the capital of ${c.name}?`,
          flag: c.code,
          answerType: typing ? 'text' : 'choice',
          options: typing ? undefined : shuffle([c, ...distractors(c, all, 3, (a, b) => a.capital !== b.capital)])
            .map((o) => ({ value: o.capital, label: o.capital })),
        };
        break;

      case 'population': {
        answer = { value: String(c.population), population: c.population, reveal: { label: formatPopulation(c.population), flag: c.code } };
        // Options at least 1.5x apart so the right one is never a coin toss between near-equal numbers.
        const apart = (a: Country, b: Country) => Math.max(a.population, b.population) / Math.min(a.population, b.population) >= 1.5;
        question = {
          ...base,
          prompt: `What is the population of ${c.name}?`,
          flag: c.code,
          answerType: typing ? 'number' : 'choice',
          options: typing ? undefined : shuffle([c, ...distractors(c, all, 3, apart)])
            .map((o) => ({ value: String(o.population), label: formatPopulation(o.population) })),
        };
        break;
      }

      case 'currency':
        // Always multiple choice: typed currency names ("Brazilian real" vs "real") are too ambiguous to grade fairly.
        answer = { value: c.currency!, reveal: { label: c.currency!, flag: c.code } };
        question = {
          ...base,
          prompt: `Which currency is used in ${c.name}?`,
          flag: c.code,
          answerType: 'choice',
          options: shuffle([c, ...distractors(c, all.filter((o) => o.currency), 3, (a, b) => a.currency !== b.currency)])
            .map((o) => ({ value: o.currency!, label: o.currency! })),
        };
        break;
    }
    return { question, answer, code: c.code };
  }

  async answer(id: number, guess: string) {
    const game = await this.game(id);
    if (game.finished_at) throw new BadRequestException('Game is over');
    const current = game.current;
    if (!current?.open) throw new BadRequestException('No open question');

    const { question, answer } = current;
    const correct =
      question.answerType === 'choice' ? guess === answer.value
      : question.answerType === 'number' ? populationClose(parsePopulation(guess), answer.population!)
      : matchesText(guess, answer.accepted!, await this.knownNames(question.kind));

    const points = correct ? (question.answerType === 'choice' ? 100 : 150) + 20 * Math.min(game.streak, 5) : 0;
    const finished = game.answered + 1 >= QUESTIONS_PER_GAME;

    // `answered = $prev` makes a double-submitted answer score only once.
    const [row] = await this.db.query<GameRow>(
      `UPDATE games SET
         score = score + $3, answered = answered + 1, correct = correct + $4,
         streak = $5, current = jsonb_set(current, '{open}', 'false'),
         finished_at = CASE WHEN $6::boolean THEN now() END
       WHERE id = $1 AND answered = $2 RETURNING *`,
      [id, game.answered, points, correct ? 1 : 0, correct ? game.streak + 1 : 0, finished],
    );
    if (!row) throw new ConflictException('Answer already submitted');

    return {
      correct,
      points,
      reveal: answer.reveal,
      score: row.score,
      streak: row.streak,
      answered: row.answered,
      correctCount: row.correct,
      total: QUESTIONS_PER_GAME,
      finished,
    };
  }

  leaderboard(mode?: Mode) {
    return this.db.query(
      `SELECT g.id, p.name, g.mode, g.input, g.score, g.correct, g.finished_at AS "finishedAt"
       FROM games g JOIN players p ON p.id = g.player_id
       WHERE g.finished_at IS NOT NULL AND ($1::text IS NULL OR g.mode = $1)
       ORDER BY g.score DESC, g.finished_at ASC LIMIT 10`,
      [mode ?? null],
    );
  }
}
