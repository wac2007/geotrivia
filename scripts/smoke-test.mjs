// End-to-end check against a running stack: node scripts/smoke-test.mjs [baseUrl]
const B = (process.argv[2] ?? 'http://localhost:8080') + '/api';
// jsonb reorders keys, so compare questions structurally.
const sortKeys = (v) => Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v;
const same = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
const call = async (p, body) => { const r = await fetch(B + p, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); return [r.status, await r.json()]; };
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

const [, player] = await call('/players', { name: '  Smoke Tester ' });
assert(player.name === 'Smoke Tester' && player.id, 'player upsert trims name');
for (const [mode, input] of [['flag','choice'],['flag','typing'],['capital','choice'],['population','typing'],['currency','typing'],['mixed','choice']]) {
  const [, game] = await call('/games', { playerId: player.id, mode, input });
  let last, seen = new Set();
  for (let i = 0; i < 10; i++) {
    const [, q] = await call(`/games/${game.id}/next`, {});
    const [, again] = await call(`/games/${game.id}/next`, {});
    if (i === 0) assert(same(q, again), `${mode}/${input}: next is idempotent`);
    if (i === 0) assert(!JSON.stringify(q).includes('accepted') && !('answer' in q), `${mode}/${input}: no answer leaked`);
    if (q.options) assert(new Set(q.options.map(o => o.value)).size === 4, `${mode}/${input}: 4 distinct options q${q.index}`);
    seen.add(q.prompt + (q.flag||''));
    const guess = q.options ? q.options[0].value : 'zzz';
    [, last] = await call(`/games/${game.id}/answer`, { answer: guess });
  }
  assert(last.finished && last.answered === 10, `${mode}/${input}: finishes after 10, score ${last.score}`);
  assert(seen.size === 10, `${mode}/${input}: no repeated country`);
  const [s] = await call(`/games/${game.id}/answer`, { answer: 'x' });
  assert(s === 400, `${mode}/${input}: answering a finished game is 400`);
}
const [, g] = await call('/games', { playerId: player.id, mode: 'capital', input: 'typing' });
const [, q] = await call(`/games/${g.id}/next`, {});
const country = q.prompt.replace('What is the capital of ', '').replace('?', '');
const [, r] = await call(`/games/${g.id}/answer`, { answer: 'definitely wrong' });
assert(r.correct === false && r.reveal.label, `typed wrong answer rejected (${country} -> ${r.reveal.label})`);
await call(`/games/${g.id}/next`, {});
const [dupA, dupB] = await Promise.all([call(`/games/${g.id}/answer`, { answer: 'a' }), call(`/games/${g.id}/answer`, { answer: 'a' })]);
assert(['200,409', '200,400'].includes([dupA[0], dupB[0]].sort().join()), `double submit scores once (${dupA[0]},${dupB[0]})`);

assert((await call('/players', { name: '' }))[0] === 400, 'empty name 400');
assert((await call('/players', { name: 'x'.repeat(25) }))[0] === 400, 'long name 400');
assert((await call('/games', { playerId: player.id, mode: 'nope', input: 'choice' }))[0] === 400, 'bad mode 400');
assert((await call('/games', { playerId: 999999, mode: 'flag', input: 'choice' }))[0] === 404, 'unknown player 404');
assert((await call('/games/abc/next', {}))[0] === 400, 'non-numeric id 400');
assert((await call('/games/999999/next', {}))[0] === 404, 'unknown game 404');
const [, lb] = await call('/leaderboard');
assert(lb.length > 0 && lb[0].name, `leaderboard has ${lb.length} rows, top ${lb[0].score}`);
assert((await call('/leaderboard?mode=bad'))[0] === 400, 'bad leaderboard mode 400');
