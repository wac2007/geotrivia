import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatPopulation, matchesText, normalize, parsePopulation, populationClose } from './answers.js';

test('normalize strips accents, case and punctuation', () => {
  assert.equal(normalize('São Tomé & Príncipe!'), 'sao tome and principe');
  assert.equal(normalize("  Côte d'Ivoire "), 'cote d ivoire');
});

test('matchesText accepts alt spellings and small typos only', () => {
  assert.ok(matchesText('brasilia', ['Brasília']));
  assert.ok(matchesText('Untied States', ['United States']));
  assert.ok(matchesText('USA', ['United States', 'USA']));
  assert.ok(!matchesText('Rome', ['Roma']), 'short words allow no typo');
  assert.ok(!matchesText('Austria', ['Australia']));
  assert.ok(!matchesText('   ', ['Chad']));
});

// The third argument lists every name the player could mean (all countries, or all capitals).
const COUNTRIES = ['Gambia', 'Zambia', 'Iceland', 'Ireland', 'United States', 'Chad', 'Romania'];
const CAPITALS = ['Kingston', 'Kingstown', 'Georgetown', 'George Town', 'Banjul', 'Lusaka'];

test('matchesText rejects the exact name of another country', () => {
  assert.ok(!matchesText('Zambia', ['Gambia', 'Republic of the Gambia'], COUNTRIES));
  assert.ok(!matchesText('Gambia', ['Zambia', 'Republic of Zambia'], COUNTRIES));
  assert.ok(!matchesText('Ireland', ['Iceland', 'Island', 'Republic of Iceland'], COUNTRIES));
  assert.ok(!matchesText('Iceland', ['Ireland', 'Republic of Ireland'], COUNTRIES));
  assert.ok(!matchesText('  zambia! ', ['Gambia'], COUNTRIES), 'case and punctuation do not hide the other country');
});

test('matchesText rejects the exact name of another capital', () => {
  assert.ok(!matchesText('Kingston', ['Kingstown'], CAPITALS));
  assert.ok(!matchesText('Kingstown', ['Kingston'], CAPITALS));
});

test('matchesText still forgives typos, alt spellings, shared flags and George Town', () => {
  assert.ok(matchesText('Untied States', ['United States', 'USA'], COUNTRIES));
  assert.ok(matchesText('Gambiaa', ['Gambia'], COUNTRIES), 'a typo that is no other country still passes');
  assert.ok(matchesText('Republic of the Gambia', ['Gambia', 'Republic of the Gambia'], COUNTRIES));
  assert.ok(matchesText('Romania', ['Chad', 'Tchad', 'Romania', 'Rumania'], COUNTRIES), 'same flag group');
  assert.ok(matchesText('Chad', ['Chad', 'Tchad', 'Romania', 'Rumania'], COUNTRIES), 'same flag group');
  assert.ok(matchesText('Georgetown', ['George Town'], CAPITALS));
  assert.ok(matchesText('George Town', ['Georgetown'], CAPITALS));
  assert.ok(matchesText('Kingstn', ['Kingston'], CAPITALS));
});

test('parsePopulation understands separators and units', () => {
  assert.equal(parsePopulation('45,000,000'), 45_000_000);
  assert.equal(parsePopulation('1.4 billion'), 1_400_000_000);
  assert.equal(parsePopulation('45m'), 45_000_000);
  assert.equal(parsePopulation('2.5 mil'), 2_500_000);
  assert.ok(Number.isNaN(parsePopulation('lots')));
  assert.ok(Number.isNaN(parsePopulation('12 parsecs')));
});

test('populationClose uses a 20% window', () => {
  assert.ok(populationClose(120, 100));
  assert.ok(populationClose(80, 100));
  assert.ok(!populationClose(121, 100));
  assert.ok(!populationClose(NaN, 100));
});

test('formatPopulation picks a readable unit', () => {
  assert.equal(formatPopulation(1_412_000_000), '1.41 billion');
  assert.equal(formatPopulation(45_300_000), '45.3 million');
  assert.equal(formatPopulation(11_312), '11,312');
});
