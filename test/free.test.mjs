import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'mvf-'));
for (const k of ['API_FOOTBALL_KEY', 'PERPLEXITY_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'DEEPSEEK_API_KEY']) delete process.env[k];
Object.assign(process.env, { DATA_DIR: dir, ODDS_API_KEY: 'secretkey', FOOTBALL_DATA_KEY: 'x', GEMINI_API_KEY: 'x', GEMINI_CALLS_PER_MINUTE: '1000000', RESULTS_GAP_MS: '0', FREE_CREDITS_PER_RUN: '6' });
rmSync(new URL('../.cache/', import.meta.url), { recursive: true, force: true });
const F = await import('../engine/free.mjs'), cfg = await import('../engine/config.mjs'), M = await import('../engine/math.mjs'), S = await import('../engine/settle.mjs');
const { analyse } = await import('../engine/run.mjs');
const date = cfg.addDays(cfg.today(), 1), t0 = Date.parse(`${date}T18:00:00+05:45`);
const G = { epl: [['Harbour Athletic', 'Millbrook Town', 1.9, .8], ['Kingsferry', 'Oldgate Rovers', 1.7, .7], ['Eastmere', 'Thornwick City', .8, 1.9]], italy_serie_a: [['Portovento', 'Castelbruno', 2.2, .7], ['Rivalta', 'Montesole', 1.8, .9]], league_of_ireland: [['Ballymore', 'Corrib', 1.4, 1.2]] };
const ev = (k, g, i) => ({ id: `${k}-${i}`, sport_key: 'soccer_' + k, commence_time: new Date(t0 + i * 36e5).toISOString().slice(0, 19) + 'Z', home_team: g[0], away_team: g[1] });
let cost = 0, calls = [], limited = false;
const R = (o, h = {}, s = 200) => new Response(JSON.stringify(o), { status: s, headers: h });
globalThis.fetch = async (url, opt) => {
  const u = new URL(url), p = u.pathname; calls.push(p);
  if (u.host === 'api.the-odds-api.com') {
    const c = p.endsWith('/odds') ? 3 : p.endsWith('/scores') ? 2 : 0; cost += c; const h = { 'x-requests-remaining': String(400 - cost), 'x-requests-last': String(c) };
    if (p.endsWith('/sports/')) return R(Object.keys(G).concat('spain_la_liga').map(k => ({ key: 'soccer_' + k })), h);
    const k = p.split('/')[3].slice(7), g = G[k] || [];
    if (p.endsWith('/events')) { assert.equal(Date.parse(u.searchParams.get('commenceTimeFrom')), Date.parse(`${date}T00:00:00+05:45`)); return R(g.map((x, i) => ev(k, x, i)), h); }
    if (p.endsWith('/odds')) return R(g.map((x, i) => { const e = ev(k, x, i), m = M.scoreMatrix(x[2], x[3]), q = s => { const w = M.goalWeights(s, m); return w.W / (w.W + w.L); }, line = x[2] > x[3] ? -.5 : .5;
      e.bookmakers = ['Pinnacle', 'Book A', 'Book B', 'Book C', 'Book D', 'Book E'].map((title, n) => { const pr = s => +(1 / (q(s) * (n === 5 ? .985 : 1.03 + n * .004))).toFixed(2); return { key: title.toLowerCase(), title, last_update: new Date().toISOString(), markets: [{ key: 'h2h', outcomes: [{ name: x[0], price: pr({ market: '1X2', side: 'home' }) }, { name: x[1], price: pr({ market: '1X2', side: 'away' }) }, { name: 'Draw', price: pr({ market: '1X2', side: 'draw' }) }] }, { key: 'totals', outcomes: ['Over', 'Under'].map(s => ({ name: s, price: pr({ market: 'OU', side: s.toLowerCase(), line: 2.5 }), point: 2.5 })) }, { key: 'spreads', outcomes: [{ name: x[1], price: pr({ market: 'AH', side: 'away', line: -line }), point: -line }, { name: x[0], price: pr({ market: 'AH', side: 'home', line }), point: line }] }] }; }); return e; }), h);
    if (p.endsWith('/scores')) return R(g.map((x, i) => ({ ...ev(k, x, i), completed: true, scores: [{ name: x[0], score: '2' }, { name: x[1], score: '0' }] })), h);
  }
  if (u.host === 'api.football-data.org') {
    const g = p.includes('/PL/') ? G.epl : p.includes('/SA/') ? G.italy_serie_a : [], teams = g.flat().filter(x => typeof x === 'string'), t = n => ({ id: 1, name: n + ' FC', shortName: n });
    const past = Array.from({ length: 12 }, (_, r) => teams.map((n, i) => [n, teams[(i + 1 + r % (teams.length - 1)) % teams.length]]).filter(([a, b]) => a !== b).map(([a, b], i) => ({ id: r * 100 + i, utcDate: new Date(t0 - (r + 1) * 7 * 864e5 + i * 36e5).toISOString(), status: 'FINISHED', homeTeam: t(a), awayTeam: t(b), score: { fullTime: { home: (r + i) % 4, away: r % 2 } } }))).flat();
    return R({ matches: [...past, ...g.map((x, i) => ({ id: 9000 + i, utcDate: ev('epl', x, i).commence_time, status: 'TIMED', homeTeam: t(x[0]), awayTeam: t(x[1]), score: { fullTime: { home: null, away: null } } }))] });
  }
  if (u.host.startsWith('generativelanguage')) {
    if (limited) return R({ error: 'quota' }, {}, 400);
    const b = JSON.parse(opt.body), web = !!b.tools; assert.ok(p.includes(web ? 'gemini-2.5-flash' : 'gemini-3.5-flash-lite'));
    return R({ candidates: [{ content: { parts: [{ text: JSON.stringify({ fixture_confirmed: false, news: {}, p_home: .5, p_draw: .3, p_away: .2, home_goals_adjustment: 0, away_goals_adjustment: 0, confidence: 'HIGH', confidence_penalty: 0, summary: 'ok', verdict: 'ok' }) }] } }] });
  }
  return R({});
};
test('club names from two sources are matched without mixing up derbies', () => {
  const list = [{ id: 1, ts: 0, home: ['Manchester United FC', 'Man United'], away: ['Wolverhampton Wanderers FC', 'Wolverhampton'] }, { id: 2, ts: 0, home: ['Manchester City FC', 'Man City'], away: ['Everton FC', 'Everton'] }];
  assert.equal(F.findMatch(list, 0, 'Manchester City', 'Everton').id, 2); assert.equal(F.findMatch(list, 0, 'Manchester United', 'Wolverhampton Wanderers').id, 1);
  assert.equal(F.findMatch(list, 0, 'Manchester City', 'Wolverhampton Wanderers'), null); assert.equal(F.findMatch(list, 9e5, 'Manchester City', 'Everton'), null);
  assert.ok(F.similar('Bayern Munich', ['FC Bayern München', 'Bayern']) >= .5); assert.ok(F.similar('Atlético Madrid', ['Club Atlético de Madrid', 'Atleti']) === 1);
});
test('free mode: full day inside the credit budget, slips, no key leaks', async () => {
  const r = await analyse(date, () => {});
  assert.equal(r.mode, 'free'); assert.equal(r.coverage.length, 36); assert.equal(r.summary.matched, 27); assert.equal(r.matches.length, 6);
  assert.equal(cost, 6, 'two competitions at 3 credits each'); assert.ok(r.limitations.some(l => /Irish Premier Division/.test(l)));
  assert.equal(r.coverage.find(c => c.n === 6).status, 'COMPLETED'); assert.equal(r.coverage.find(c => c.n === 25).status, 'DATA UNAVAILABLE'); assert.equal(r.coverage.find(c => c.n === 13).status, 'NO FIXTURES');
  const m = r.matches.find(x => x.home === 'Harbour Athletic'); assert.ok(m.model.own && m.home_team.last10.played === 10 && m.markets.length >= 5); assert.equal(m.home_team.stats.xg.label, 'UNAVAILABLE'); assert.ok(m.standing.home >= 1);
  assert.ok(r.slips.singles.length >= 1); assert.ok(r.slips.double.odds >= 2 && r.slips.acca.legs.length >= 3 && r.slips.acca.odds >= 2);
  assert.ok(!JSON.stringify(r).includes('secretkey'));
  await analyse(date, () => {}); assert.equal(cost, 9, 'a second run loads the competition that was skipped');
  await analyse(date, () => {}); assert.equal(cost, 9, 'prices already loaded are not paid for twice');
});
test('free mode settles from scores; cup scores are left for a manual check', async () => {
  const old = new Date(Date.now() - 864e5).toISOString(), leg = (cup, id = 'league_of_ireland-0') => ({ fixtureId: id, src: { sport: 'soccer_league_of_ireland', cup, fd: null }, kickoff: old, market: '1X2', side: 'home', odds: 1.8 });
  const go = async l => { const h = { slips: [{ status: 'OPEN', legs: [l] }] }; await S.settleHistory(h); return h.slips[0]; };
  assert.equal((await go(leg(false))).back, 1.8); assert.equal((await go(leg(true))).status, 'MANUAL');
  assert.equal((await go({ ...leg(false), kickoff: new Date(Date.now() - 9 * 864e5).toISOString() })).status, 'MANUAL');
});
test('free mode still works when the AI refuses', async () => {
  limited = true; const r = await analyse(cfg.addDays(date, 0), () => {}); assert.ok(r.slips.singles.length >= 1); limited = false;
});
