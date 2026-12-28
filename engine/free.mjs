// FREE MODE. Used when ODDS_API_KEY is set and API_FOOTBALL_KEY is not.
// The Odds API (500 free credits a month) supplies matches and prices.
// football-data.org (free, optional) supplies results for nine leagues, which gives form and our own goal model.
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { config } from './config.mjs';
import { teamSummary, blankStats } from './football.mjs';

const SPORTS = { 1: 'uefa_champs_league', 2: 'uefa_europa_league', 3: 'uefa_europa_conference_league', 5: 'uefa_champs_league_women', 6: 'epl', 7: 'fa_cup', 8: 'england_efl_cup', 9: 'efl_champ', 10: 'england_league1', 11: 'england_efl_trophy', 13: 'spain_la_liga', 14: 'spain_copa_del_rey', 16: 'germany_bundesliga', 17: 'germany_bundesliga2', 18: 'germany_dfb_pokal', 19: 'italy_serie_a', 20: 'italy_coppa_italia', 21: 'france_ligue_one', 22: 'france_ligue_two', 23: 'france_coupe_de_france', 24: 'portugal_primeira_liga', 26: 'netherlands_eredivisie', 29: 'belgium_first_div', 32: 'turkey_super_league', 33: 'austria_bundesliga', 34: 'norway_eliteserien', 36: 'league_of_ireland' };
const RESULTS = { 1: 'CL', 6: 'PL', 9: 'ELC', 13: 'PD', 16: 'BL1', 19: 'SA', 21: 'FL1', 24: 'PPL', 26: 'DED' };
const CACHE = new URL('../.cache/free/', import.meta.url);
const sleep = ms => new Promise(r => setTimeout(r, ms));
export const credits = { remaining: null, spent: 0 };

async function cached(id, ttl, load) {
  const file = new URL(createHash('sha1').update(id).digest('hex') + '.json', CACHE);
  try { if (Date.now() - (await stat(file)).mtimeMs < ttl * 60000) return JSON.parse(await readFile(file, 'utf8')); } catch { /* not cached */ }
  const out = await load();
  await mkdir(CACHE, { recursive: true }); await writeFile(file, JSON.stringify(out));
  return out;
}
async function get(name, url, headers = {}) {
  let last;
  for (let i = 0; i < 3; i++) {
    let r;
    try { r = await fetch(url, { headers, signal: AbortSignal.timeout(30000) }); } catch { last = new Error(`${name}: could not connect`); await sleep(1500 * 2 ** i); continue; }
    if (name === 'The Odds API') { const left = r.headers.get('x-requests-remaining'); if (left !== null) credits.remaining = +left; credits.spent += +(r.headers.get('x-requests-last') || 0); }
    if (r.ok) return r.json();
    // Never repeat the address or reply: the address holds the key.
    last = new Error(`${name}: ${r.status === 401 || r.status === 403 ? 'the key was refused or the monthly allowance is used up' : `HTTP ${r.status}`}`);
    if (r.status !== 429 && r.status < 500) throw last;
    await sleep(name === 'The Odds API' ? 1500 * 2 ** i : 20000);
  }
  throw last;
}
const odds = (path, params = {}) => get('The Odds API', `https://api.the-odds-api.com/v4/sports${path}?${new URLSearchParams({ apiKey: config.oddsKey, ...params })}`);
export const testOdds = () => odds('/');

let fdQueue = Promise.resolve();
const results = code => (fdQueue = fdQueue.catch(() => {}).then(() => cached(`fd-${code}`, 180, async () => {
  const r = await get('football-data.org', `https://api.football-data.org/v4/competitions/${code}/matches`, { 'X-Auth-Token': config.resultsKey });
  await sleep(config.resultsGapMs); // free plan is limited per minute
  return r.matches.map(m => ({ id: m.id, ts: Date.parse(m.utcDate) / 1000, status: m.status, home: [m.homeTeam.name, m.homeTeam.shortName], away: [m.awayTeam.name, m.awayTeam.shortName], h: m.score?.regularTime?.home ?? m.score?.fullTime?.home ?? null, a: m.score?.regularTime?.away ?? m.score?.fullTime?.away ?? null }));
})));

/* ---- the same club is written differently by each source ---- */
const DROP = new Set(['fc', 'cf', 'afc', 'sc', 'ac', 'as', 'ss', 'ssc', 'cd', 'ud', 'rc', 'rcd', 'sv', 'vfb', 'vfl', 'tsg', 'fsv', 'cp', 'club', 'de', 'the', 'and', 'calcio', 'futbol', 'football']);
const words = n => new Set(String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ø/g, 'o').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 1 && !DROP.has(w) && !/^\d+$/.test(w)));
export function similar(a, names) {
  const A = words(a);
  return Math.max(0, ...names.filter(Boolean).map(n => { const B = words(n); if (!A.size || !B.size) return 0; let hit = 0; for (const x of A) for (const y of B) if (x === y || (x.length > 3 && y.length > 3 && (x.startsWith(y) || y.startsWith(x)))) { hit++; break; } return hit / Math.min(A.size, B.size); }));
}
/** Same kickoff (within 3 hours) and BOTH names must agree, so two derbies are never swapped. */
export function findMatch(list, ts, home, away) {
  const hits = list.filter(m => Math.abs(m.ts - ts) < 3 * 3600).map(m => [m, Math.min(similar(home, m.home), similar(away, m.away))]).filter(x => x[1] >= 0.6).sort((a, b) => b[1] - a[1]);
  return hits[0] && (!hits[1] || hits[0][1] > hits[1][1]) ? hits[0][0] : null;
}

const STATUS = { POSTPONED: 'PST', CANCELLED: 'CANC', SUSPENDED: 'SUSP' };
export async function discover(date, comps, log) {
  const from = Date.parse(`${date}T00:00:00+05:45`), iso = t => new Date(t).toISOString().slice(0, 19) + 'Z';
  const active = new Set((await odds('/')).map(s => s.key)); // free call
  const jobs = [], info = new Map(), problems = [];
  for (const c of comps) {
    const key = SPORTS[c.n] && `soccer_${SPORTS[c.n]}`;
    info.set(c.n, { covered: !!key, active: !!key && active.has(key) });
    if (!key || !active.has(key)) continue;
    let events;
    try { events = await odds(`/${key}/events`, { commenceTimeFrom: iso(from), commenceTimeTo: iso(from + 864e5 - 1000) }); } catch (e) { info.get(c.n).error = e.message; continue; } // free call
    if (!events.length) continue;
    let list = [];
    if (config.resultsKey && RESULTS[c.n]) { try { list = await results(RESULTS[c.n]); } catch (e) { problems.push(e.message); } }
    for (const e of events) {
      const ts = Date.parse(e.commence_time) / 1000, m = findMatch(list, ts, e.home_team, e.away_team);
      jobs.push({ c, key, list, m, f: { fixture: { id: e.id, timestamp: ts, date: new Date(ts * 1000).toISOString(), status: { short: STATUS[m?.status] || (ts * 1000 > Date.now() ? 'NS' : 'LIVE') }, venue: null }, league: { id: key, name: c.name, country: c.country, round: null }, teams: { home: { id: 'H', name: e.home_team }, away: { id: 'A', name: e.away_team } } } });
    }
  }
  // Prices cost 3 credits per competition. Spend evenly over the month; competitions with most matches first.
  const now = new Date(), daysLeft = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate() - now.getUTCDate() + 1;
  let budget = config.freeCredits || Math.max(3, Math.min(30, Math.floor((credits.remaining ?? 0) / daysLeft)));
  budget = Math.min(budget, credits.remaining ?? budget);
  const groups = [...Map.groupBy(jobs.filter(j => j.f.fixture.status.short === 'NS'), j => j.key)].sort((a, b) => b[1].length - a[1].length);
  const skipped = [];
  for (const [key, list] of groups) {
    const id = `odds-${key}-${date}`; let fresh = false;
    if (budget < 3) { try { await stat(new URL(createHash('sha1').update(id).digest('hex') + '.json', CACHE)); } catch { skipped.push(list[0].c.name); continue; } }
    try {
      const data = await cached(id, 360, async () => { if (budget < 3) throw new Error('no credits left for today'); fresh = true; budget -= 3; return odds(`/${key}/odds`, { regions: 'eu', markets: 'h2h,spreads,totals', oddsFormat: 'decimal', commenceTimeFrom: iso(from), commenceTimeTo: iso(from + 864e5 - 1000) }); });
      for (const j of list) j.event = data.find(e => e.id === j.f.fixture.id);
      if (fresh) log(`Loaded prices for ${list[0].c.name}, ${credits.remaining ?? '?'} free credits left this month`);
    } catch (e) { skipped.push(list[0].c.name); problems.push(e.message); }
  }
  return { jobs, info, skipped, problems };
}

/** Rewrite The Odds API prices in the shape the market reader uses. */
export function toBookmakers(event) {
  return (event?.bookmakers || []).filter(b => !/matchbook|_ex_/.test(b.key)).map(b => ({ name: b.title, bets: b.markets.map(m => {
    const side = n => (n === event.home_team ? 'Home' : n === event.away_team ? 'Away' : n), plus = p => (p > 0 ? `+${p}` : `${p}`);
    if (m.key === 'h2h') return { name: 'Match Winner', values: m.outcomes.map(o => ({ value: side(o.name), odd: o.price })) };
    if (m.key === 'totals') return { name: 'Goals Over/Under', values: m.outcomes.map(o => ({ value: `${o.name} ${o.point}`, odd: o.price })) };
    if (m.key === 'spreads') return { name: 'Asian Handicap', values: m.outcomes.map(o => ({ value: `${side(o.name)} ${plus(o.point)}`, odd: o.price })) };
    return { name: m.key, values: [] };
  }) }));
}

const rowsFor = (list, names, ts) => list.filter(m => m.status === 'FINISHED' && m.h !== null && m.ts < ts).flatMap(m => {
  const home = m.home[0] === names[0], away = m.away[0] === names[0];
  if (!home && !away) return [];
  const gf = home ? m.h : m.a, ga = home ? m.a : m.h;
  return [{ id: m.id, ts: m.ts, date: new Date(m.ts * 1000).toISOString().slice(0, 10), competition: 'Same competition', venue: home ? 'H' : 'A', opponent: home ? m.away[0] : m.home[0], gf, ga, res: gf > ga ? 'W' : gf < ga ? 'L' : 'D', formation: null, coach: null, ...blankStats() }];
}).sort((a, b) => b.ts - a.ts);

export function tableFrom(list) {
  const t = new Map(), row = n => t.get(n) || t.set(n, { team: { id: n }, points: 0, gd: 0, home: { played: 0, goals: { for: 0, against: 0 } }, away: { played: 0, goals: { for: 0, against: 0 } } }).get(n);
  for (const m of list) if (m.status === 'FINISHED' && m.h !== null) for (const [n, v, gf, ga] of [[m.home[0], 'home', m.h, m.a], [m.away[0], 'away', m.a, m.h]]) { const r = row(n); r[v].played++; r[v].goals.for += gf; r[v].goals.against += ga; r.gd += gf - ga; r.points += gf > ga ? 3 : gf === ga ? 1 : 0; }
  return [[...t.values()].sort((a, b) => b.points - a.points || b.gd - a.gd).map((r, i) => ({ ...r, rank: i + 1 }))];
}

export function gatherFree(j) {
  const { list, m, f } = j, ts = f.fixture.timestamp, bookmakers = toBookmakers(j.event), gaps = [], table = m ? tableFrom(list) : null;
  if (!m) gaps.push(RESULTS[j.c.n] ? (config.resultsKey ? 'This match could not be linked to the free results feed, so form is unavailable' : 'No FOOTBALL_DATA_KEY set, so form is unavailable') : 'The free results feed does not cover this competition, so form is unavailable');
  gaps.push('Free mode has no injury, xG, shots or corners feed');
  if (!bookmakers.length) gaps.push('No prices loaded for this match');
  const of = t => table?.[0].find(r => r.team.id === t) || null;
  return { table, home: teamSummary(m ? rowsFor(list, m.home, ts) : [], ts), away: teamSummary(m ? rowsFor(list, m.away, ts) : [], ts),
    h2h: m ? list.filter(x => x.status === 'FINISHED' && x.ts < ts && [x.home[0], x.away[0]].includes(m.home[0]) && [x.home[0], x.away[0]].includes(m.away[0])).map(x => ({ date: new Date(x.ts * 1000).toISOString().slice(0, 10), home: x.home[0], away: x.away[0], score: `${x.h}-${x.a}` })) : [],
    injuries: [], standing: { home: m ? of(m.home[0]) : null, away: m ? of(m.away[0]) : null }, odds: bookmakers, oddsUpdated: j.event?.bookmakers?.[0]?.last_update || null, gaps };
}

/** Finished matches for settlement, in the shape settle.mjs reads. Free results feed first, credits second. */
export async function finished(legs) {
  const map = new Map(), left = [];
  const put = (l, status, h, a) => map.set(l.fixtureId, { fixture: { status: { short: status } }, teams: { home: { id: 'H' }, away: { id: 'A' } }, score: { fulltime: { home: h, away: a } } });
  for (const l of legs) {
    const code = l.src?.fd && config.resultsKey ? l.src.fd[0] : null;
    let m = null; if (code) { try { m = (await results(code)).find(x => x.id === l.src.fd[1]); } catch { /* use the other source */ } }
    if (m?.status === 'FINISHED' && m.h !== null) put(l, 'FT', m.h, m.a); else if (m && STATUS[m.status]) put(l, STATUS[m.status], null, null); else left.push(l);
  }
  for (const [sport, ls] of Map.groupBy(left.filter(l => l.src?.sport), l => l.src.sport)) {
    const recent = ls.filter(l => Date.now() - Date.parse(l.kickoff) < 3 * 864e5);
    // Older than the free score history: ask the user to check rather than leaving it open for ever.
    ls.filter(l => !recent.includes(l)).forEach(l => put(l, 'FT', null, null));
    if (!recent.length) continue;
    const list = await odds(`/${sport}/scores`, { daysFrom: 3 }); // 2 credits
    for (const l of recent) {
      const e = list.find(x => x.id === l.fixtureId); if (!e?.completed || !e.scores) continue;
      const s = n => +e.scores.find(x => x.name === n)?.score;
      // Cup scores may include extra time, so they need a check by hand.
      if (l.src.cup || !Number.isFinite(s(e.home_team)) || !Number.isFinite(s(e.away_team))) put(l, 'FT', null, null); else put(l, 'FT', s(e.home_team), s(e.away_team));
    }
  }
  return map;
}
export const srcOf = j => ({ sport: j.key, cup: j.c.cup, fd: j.m ? [RESULTS[j.c.n], j.m.id] : null });
