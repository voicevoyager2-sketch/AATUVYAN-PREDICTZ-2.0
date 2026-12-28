import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mockFetch } from '../scripts/mock.mjs';

const dir = mkdtempSync(join(tmpdir(), 'mv-'));
Object.assign(process.env, { DATA_DIR: dir, API_FOOTBALL_KEY: 'x', PERPLEXITY_API_KEY: 'x', GEMINI_API_KEY: 'x', OPENAI_API_KEY: 'x', ANTHROPIC_API_KEY: 'x', DEEPSEEK_API_KEY: 'x', API_CALLS_PER_MINUTE: '1000000' });
const cache = new URL('../.cache/', import.meta.url); rmSync(cache, { recursive: true, force: true });
const M = await import('../engine/math.mjs'), K = await import('../engine/markets.mjs'), S = await import('../engine/settle.mjs'), C = await import('../engine/competitions.mjs'), A = await import('../engine/agents.mjs'), cfg = await import('../engine/config.mjs');
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);

test('score matrix sums to 1 and 1X2 is consistent', () => {
  const m = M.scoreMatrix(1.7, 1.1), o = M.overview(m);
  near(m.flat().reduce((a, b) => a + b, 0), 1); near(o.home + o.draw + o.away, 1);
});
test('handicap, draw no bet and quarter lines settle correctly', () => {
  const s = (market, side, line, h, a) => M.settleGoals({ market, side, line }, h, a);
  assert.equal(s('AH', 'home', -1, 2, 1), 0); assert.equal(s('AH', 'home', -0.75, 2, 1), 0.5); assert.equal(s('AH', 'home', -1.25, 2, 1), -0.5);
  assert.equal(s('AH', 'away', 0.5, 1, 1), 1); assert.equal(s('AH', 'away', -0.5, 1, 1), -1); assert.equal(s('AH', 'away', 0.25, 1, 1), 0.5);
  assert.equal(s('DNB', 'home', undefined, 1, 1), 0); assert.equal(s('DC', '12', undefined, 1, 1), -1); assert.equal(s('DC', 'X2', undefined, 1, 1), 1);
  assert.equal(s('OU', 'over', 2, 1, 1), 0); assert.equal(s('OU', 'over', 2.25, 1, 1), -0.5); assert.equal(s('OU', 'under', 2.25, 1, 1), 0.5); assert.equal(s('TTA', 'under', 1.5, 3, 1), 1);
  assert.equal(s('BTTS', 'no', undefined, 3, 0), 1);
});
test('returns for full, half, void and lost bets', () => {
  near(S.factor(1, 1.8), 1.8); near(S.factor(.5, 1.8), 1.4); near(S.factor(0, 1.8), 1); near(S.factor(-.5, 1.8), .5); near(S.factor(-1, 1.8), 0);
});
test('expected value formula matches brute force for every line type', () => {
  const m = M.scoreMatrix(1.5, 1.2);
  for (const sel of [{ market: 'AH', side: 'home', line: -0.75 }, { market: 'AH', side: 'away', line: 0.25 }, { market: 'OU', side: 'over', line: 2 }, { market: 'DNB', side: 'away' }]) {
    const w = M.goalWeights(sel, m), o = 1.93; let brute = 0;
    m.forEach((r, i) => r.forEach((p, j) => { brute += p * (S.factor(M.settleGoals(sel, i, j), o) - 1); }));
    near(w.W * (o - 1) - w.L, brute, 1e-9); const q = w.W / (w.W + w.L); near((w.W + w.L) * (q * o - 1), brute, 1e-9);
  }
});
test('margin removal and market fitting recover the true numbers', () => {
  near(M.devig([1.9, 1.9])[0], .5); near(M.devig([1.2, 1.3, 1.5], 2).reduce((a, b) => a + b, 0), 2);
  const m = M.scoreMatrix(1.8, 0.9), t = [['1X2', 'home'], ['1X2', 'draw'], ['1X2', 'away'], ['OU', 'over', 2.5]].map(([market, side, line]) => { const sel = { market, side, line }, w = M.goalWeights(sel, m); return { sel, q: w.W / (w.W + w.L) }; });
  const f = M.fitMarket(t, -0.08); near(f.home, 1.8, .03); near(f.away, .9, .03);
});
test('both ways of writing the away handicap give the same answer', async () => {
  const get = async flip => { const x = mockFetch({ date: '2030-01-05', flipAway: flip }); const r = await (await x.fetch('https://v3.football.api-sports.io/odds?fixture=5000')).json(); return K.readMarket(r.response[0].bookmakers).cons; };
  for (const flip of [true, false]) { const c = await get(flip), a = c.get('AH:away:0.5').q, home = c.get('1X2:home').q; near(a, 1 - home, .03); assert.ok(c.get('AH:away:1.5').q > a); }
});
test('a lone outlier price is ignored', () => {
  assert.equal(K.bestPrice([{ book: 'a', odds: 3.5 }, { book: 'b', odds: 1.8 }, { book: 'c', odds: 1.78 }]).book, 'b');
  assert.equal(K.bestPrice([{ book: 'a', odds: 1.85 }, { book: 'b', odds: 1.8 }]).book, 'a');
});
test('all 36 competitions exist and similar names are not confused', () => {
  assert.equal(C.COMPETITIONS.length, 36); assert.deepEqual(C.COMPETITIONS.map(c => c.n), Array.from({ length: 36 }, (_, i) => i + 1));
  const lg = (id, name, c) => ({ league: { id, name }, country: { name: c } });
  const r = C.resolveCompetitions([lg(1, 'Premier League', 'England'), lg(2, 'Premier League', 'Wales'), lg(3, 'Bundesliga', 'Germany'), lg(4, 'Bundesliga', 'Austria'), lg(5, 'UEFA Champions League', 'World'), lg(6, 'UEFA Champions League Women', 'World'), lg(7, 'FA Cup', 'England'), lg(8, "FA Women's Cup", 'England'), lg(9, 'Eredivisie', 'Netherlands'), lg(10, 'Eredivisie Women', 'Netherlands'), lg(11, 'Serie A', 'Italy'), lg(12, 'Serie A', 'Brazil'), lg(13, 'Süper Lig', 'Turkey')]);
  const id = n => r.find(c => c.n === n).leagueIds; assert.deepEqual([id(6), id(16), id(33), id(1), id(5), id(7), id(12), id(26), id(28), id(19), id(32)], [[1], [3], [4], [5], [6], [7], [8], [9], [10], [11], [13]]);
  assert.ok(C.isQualifyingRound('3rd Qualifying Round')); assert.ok(C.isQualifyingRound('Play-offs')); assert.ok(!C.isQualifyingRound('Knockout Round Play-offs'));
});
test('impossible dates are refused', () => { assert.ok(cfg.validDate('2028-02-29')); assert.ok(!cfg.validDate('2027-02-29')); assert.ok(!cfg.validDate('2026-1-1')); });
test('AI replies wrapped in text still parse', () => assert.deepEqual(A.parseJson('Sure!\n```json\n{"a":1}\n```'), { a: 1 }));

test('full day: discovery, analysis, five agents, slips, record and settlement', async () => {
  const date = cfg.addDays(cfg.today(), 1), mock = mockFetch({ date }); globalThis.fetch = mock.fetch;
  const { analyse } = await import('../engine/run.mjs'); const r = await analyse(date, () => {});
  assert.equal(r.coverage.length, 36); assert.equal(r.matches.length, 11); assert.equal(r.summary.analysed, 11);
  assert.ok(!r.matches.some(m => m.fixtureId === 6000), 'Welsh Premier League must not be mixed in');
  assert.equal(r.coverage.find(c => c.n === 15).status, 'DATA UNAVAILABLE'); assert.equal(r.coverage.find(c => c.n === 13).status, 'NO FIXTURES');
  assert.equal(r.coverage.find(c => c.n === 19).status, 'COMPLETED'); assert.equal(r.coverage.find(c => c.n === 9).status, 'PARTIALLY VERIFIED');
  assert.ok(r.matches.every(m => /^M\d{3}$/.test(m.uid)));
  const { singles, double, acca } = r.slips, all = [...singles, double, acca];
  assert.ok(singles.length <= 4 && singles.length >= 1); assert.equal(double.legs.length, 2); assert.ok(double.odds >= 2); assert.ok(acca.legs.length >= 3); assert.ok(acca.odds >= 2);
  for (const s of all) {
    assert.equal(new Set(s.legs.map(l => l.fixtureId)).size, s.legs.length, 'one leg per match'); assert.equal(new Set(s.legs.map(l => l.book)).size, 1, 'one bookmaker');
    near(s.odds, s.legs.reduce((p, l) => p * l.odds, 1), .006); if (s.grade === 'VALUE') { assert.ok(s.ev > 0); assert.ok(s.legs.every(l => l.odds >= l.minOdds - .011)); }
    for (const l of s.legs) assert.notEqual(l.fixtureId, 5010, 'postponed match is never picked');
  }
  const veto = r.matches.find(m => m.ai.vetoes.length); assert.ok(veto); assert.ok(!all.some(s => s.legs.some(l => l.fixtureId === veto.fixtureId && veto.ai.vetoes.includes(l.key))));
  // Agents B and C must not see prices or each other; limits are enforced; bad links are dropped.
  for (const c of mock.calls.ai.filter(c => 'BC'.includes(c.role))) { assert.ok(!/candidates|statistical_report|tactical_report|Bookmaker A/.test(c.user)); }
  assert.ok(r.matches.filter(m => m.ai.adjustment).every(m => Math.abs(m.ai.adjustment.away) <= .15)); assert.ok(!JSON.stringify(r).includes('javascript:'));
  assert.equal(new Set(Object.values(r.matches[0].ai.agents).map(a => a.provider)).size, 5);
  assert.ok(r.matches[0].ai.notes.length === 0 || r.matches.some(m => m.ai.notes.some(n => /Material disagreement/.test(n))));
  assert.equal(r.recorded, true);
  const h = JSON.parse(readFileSync(join(dir, 'history.json'))); assert.equal(h.slips.length, singles.length + 2);
  // Every match ends 2-1; check settlement against hand logic.
  const done = mockFetch({ date, finished: true }), fx = new Map((await (await done.fetch(`https://v3.football.api-sports.io/fixtures?date=${date}`)).json()).response.map(f => [f.fixture.id, f]));
  for (const s of h.slips) { const x = S.settleSlip(structuredClone(s), id => fx.get(id)); const count = s.legs.some(l => K.COUNT_MARKETS.includes(l.market)); assert.ok(['WON', 'LOST', 'VOID', ...(count ? ['MANUAL'] : [])].includes(x.status)); if (x.status === 'WON') assert.ok(x.back > 1); }
  assert.equal(S.record(h, date, r.slips, Date.parse(r.matches[4].kickoff) + 864e5), false, 'slips are never recorded or changed after kickoff');
});
test('extra time does not affect 90-minute settlement', () => {
  const fx = { fixture: { status: { short: 'AET' } }, teams: { home: { id: 1 }, away: { id: 2 } }, goals: { home: 2, away: 1 }, score: { fulltime: { home: 1, away: 1 } } };
  assert.equal(S.legResult({ market: '1X2', side: 'draw' }, fx), 1); assert.equal(S.legResult({ market: 'CORNERS', side: 'over', line: 9.5 }, fx), 'MANUAL');
});
test('a failing AI falls back to another provider and never leaks its error text', async () => {
  const date = cfg.addDays(cfg.today(), 2), mock = mockFetch({ date });
  globalThis.fetch = async (u, o) => (String(u).includes('api.openai.com') ? new Response('{"error":"Incorrect API key provided: sk-secret123"}', { status: 401 }) : mock.fetch(u, o));
  const { analyse } = await import('../engine/run.mjs'); const r = await analyse(date, () => {});
  assert.equal(r.matches[0].ai.agents.E.provider, 'Anthropic Claude'); assert.ok(!JSON.stringify(r).includes('sk-secret')); assert.ok(r.limitations.some(l => /OpenAI GPT.*HTTP 401/.test(l)));
});
