// Pure answer-checking helpers: no Nest, no DB, so they are trivially testable.

/** "São Tomé & Príncipe!" -> "sao tome and principe" */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function levenshtein(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length];
}

/** Spaces ignored too, so "Georgetown" and "George Town" are the same name. */
const squash = (text: string) => normalize(text).replace(/ /g, '');

/**
 * Typed answer matches any accepted spelling, forgiving one typo per 6 letters.
 * `known` lists every name of the same kind (all countries, or all capitals): typing
 * one of those exactly is a different answer, not a typo ("Zambia" is not "Gambia").
 */
export function matchesText(guess: string, accepted: string[], known: string[] = []): boolean {
  const g = normalize(guess);
  if (!g) return false;
  const flat = squash(guess);
  if (accepted.some((candidate) => squash(candidate) === flat)) return true;
  if (known.some((name) => squash(name) === flat)) return false;
  return accepted.some((candidate) => {
    const c = normalize(candidate);
    return levenshtein(c, g) <= Math.floor(c.length / 6);
  });
}

const MULTIPLIERS: Record<string, number> = {
  k: 1e3, thousand: 1e3, m: 1e6, mi: 1e6, mil: 1e6, million: 1e6, millions: 1e6,
  b: 1e9, bn: 1e9, billion: 1e9, billions: 1e9,
};

/** "1.4 billion", "45m", "45,000,000", "2.3 mil" -> number; NaN when unreadable. */
export function parsePopulation(input: string): number {
  const m = input.trim().toLowerCase().replace(/[,_\s]/g, '').match(/^(\d+(?:\.\d+)?)([a-z]*)$/);
  if (!m) return NaN;
  const unit = m[2] ? MULTIPLIERS[m[2]] : 1;
  return unit ? Math.round(parseFloat(m[1]) * unit) : NaN;
}

/** Population guesses count as right within ±20 %. */
export const POPULATION_TOLERANCE = 0.2;

export function populationClose(guess: number, actual: number): boolean {
  return Number.isFinite(guess) && Math.abs(guess - actual) / actual <= POPULATION_TOLERANCE;
}

export function formatPopulation(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} billion`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} million`;
  return n.toLocaleString('en-US');
}
