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
