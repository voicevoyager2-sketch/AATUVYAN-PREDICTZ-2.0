// API-Football v3 client: rate limited, retried, cached on disk.
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { config } from './config.mjs';

const BASE = 'https://v3.football.api-sports.io';
const CACHE = new URL('../.cache/football/', import.meta.url);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let nextSlot = 0;
export const usage = { calls: 0, cached: 0, remaining: null };

async function slot() {
  const gap = 60000 / config.callsPerMinute, now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + gap;
  if (at > now) await sleep(at - now);
}

/** ttl in minutes. Throws an Error with a readable message on failure. */
export async function api(path, params = {}, ttl = 60) {
  const url = `${BASE}/${path}?${new URLSearchParams(params)}`;
  const file = new URL(createHash('sha1').update(url).digest('hex') + '.json', CACHE);
  if (ttl > 0) {
    try {
      if (Date.now() - (await stat(file)).mtimeMs < ttl * 60000) { usage.cached++; return JSON.parse(await readFile(file, 'utf8')); }
    } catch { /* not cached */ }
  }
  let last;
  for (let attempt = 0; attempt < 4; attempt++) {
    await slot();
    let res, body;
    try {
      res = await fetch(url, { headers: { 'x-apisports-key': config.footballKey }, signal: AbortSignal.timeout(30000) });
      usage.calls++;
      usage.remaining = res.headers.get('x-ratelimit-requests-remaining') ?? usage.remaining;
      body = await res.json();
    } catch (e) { last = e; await sleep(1500 * 2 ** attempt); continue; }
    const errs = body.errors && Object.entries(body.errors);
    if (res.ok && !(errs && errs.length)) {
      const out = { response: body.response, paging: body.paging };
      if (ttl > 0) { await mkdir(CACHE, { recursive: true }); await writeFile(file, JSON.stringify(out)); }
      return out;
    }
    const msg = errs?.map(([k, v]) => `${k}: ${v}`).join('; ') || `HTTP ${res.status}`;
    last = new Error(`API-Football ${path}: ${msg}`);
    if (res.status === 429 || res.status >= 500 || errs?.some(([k]) => k === 'rateLimit')) { await sleep(res.status === 429 || errs?.length ? 20000 : 2000 * 2 ** attempt); continue; }
    throw last;
  }
  throw last;
}

const val = (stats, type) => {
  const v = stats?.find(s => s.type?.toLowerCase() === type.toLowerCase())?.value;
  if (v === null || v === undefined || v === '') return null; // unavailable is never zero
  const n = parseFloat(String(v).replace('%', ''));
  return Number.isFinite(n) ? n : null;
};
const mean = a => { const v = a.filter(x => x !== null && x !== undefined); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };
const round = (x, d = 2) => (x === null || x === undefined ? null : +x.toFixed(d));

const STATS = {
  xg: 'expected_goals', shots: 'Total Shots', sot: 'Shots on Goal', shotsOff: 'Shots off Goal', blocked: 'Blocked Shots',
  insideBox: 'Shots insidebox', possession: 'Ball Possession', passPct: 'Passes %', corners: 'Corner Kicks', red: 'Red Cards',
};

export const blankStats = () => Object.fromEntries(Object.keys(STATS).flatMap(k => [[k, null], [k + 'A', null]]));

/** Turn detailed past fixtures into one tidy row per match, seen from teamId. */
export function matchRows(teamId, details) {
  return details
    .filter(f => ['FT', 'AET', 'PEN'].includes(f.fixture.status.short) && f.score.fulltime.home !== null)
    .sort((a, b) => b.fixture.timestamp - a.fixture.timestamp)
    .map(f => {
      const home = f.teams.home.id === teamId;
      const own = f.statistics?.find(s => s.team.id === teamId)?.statistics;
      const opp = f.statistics?.find(s => s.team.id !== teamId)?.statistics;
      const gf = home ? f.score.fulltime.home : f.score.fulltime.away, ga = home ? f.score.fulltime.away : f.score.fulltime.home;
      const lu = f.lineups?.find(l => l.team.id === teamId);
      const row = { id: f.fixture.id, date: f.fixture.date.slice(0, 10), ts: f.fixture.timestamp, competition: f.league.name, venue: home ? 'H' : 'A',
        opponent: home ? f.teams.away.name : f.teams.home.name, gf, ga, res: gf > ga ? 'W' : gf < ga ? 'L' : 'D',
        formation: lu?.formation || null, coach: lu?.coach?.name || null };
      for (const [k, t] of Object.entries(STATS)) { row[k] = val(own, t); row[k + 'A'] = val(opp, t); }
      return row;
    });
}

export function teamSummary(rows, kickoffTs) {
  const last = rows.slice(0, 10), five = rows.slice(0, 5);
  const agg = list => ({
    played: list.length, results: list.map(r => r.res).join(''),
    goalsFor: list.reduce((s, r) => s + r.gf, 0), goalsAgainst: list.reduce((s, r) => s + r.ga, 0),
    avgFor: round(mean(list.map(r => r.gf))), avgAgainst: round(mean(list.map(r => r.ga))),
    cleanSheets: list.filter(r => r.ga === 0).length, failedToScore: list.filter(r => r.gf === 0).length,
    over25: list.filter(r => r.gf + r.ga > 2.5).length, btts: list.filter(r => r.gf && r.ga).length,
  });
  const stats = {};
  for (const k of Object.keys(STATS)) for (const s of ['', 'A']) {
    const v = last.map(r => r[k + s]).filter(x => x !== null);
    stats[k + s] = { avg: round(mean(v)), n: v.length, label: v.length ? 'VERIFIED' : 'UNAVAILABLE' };
  }
  const forms = last.map(r => r.formation).filter(Boolean), count = {};
  forms.forEach(f => (count[f] = (count[f] || 0) + 1));
  const coaches = [...new Set(last.map(r => r.coach).filter(Boolean))];
  const gxg = last.filter(r => r.xg !== null);
  return {
    last5: agg(five), last10: agg(last), home: agg(last.filter(r => r.venue === 'H')), away: agg(last.filter(r => r.venue === 'A')),
    stats, formations: Object.entries(count).sort((a, b) => b[1] - a[1]).map(([f, n]) => `${f} (${n})`), coaches,
    managerChanged: coaches.length > 1,
    restDays: rows[0] && kickoffTs ? Math.floor((kickoffTs - rows[0].ts) / 86400) : null,
    matchesLast14Days: kickoffTs ? rows.filter(r => kickoffTs - r.ts < 14 * 86400).length : null,
    // goals minus xG over matches that have xG: positive = scoring above chances created
    finishingVsXg: gxg.length >= 4 ? round(mean(gxg.map(r => r.gf - r.xg))) : null,
    concedingVsXg: gxg.length >= 4 ? round(mean(gxg.filter(r => r.xgA !== null).map(r => r.ga - r.xgA))) : null,
    matches: last,
  };
}

export function leagueAverages(standings) {
  const rows = (standings || []).flat(2);
  const t = rows.reduce((s, r) => ({ hp: s.hp + (r.home?.played || 0), hf: s.hf + (r.home?.goals?.for || 0), ap: s.ap + (r.away?.played || 0), af: s.af + (r.away?.goals?.for || 0) }), { hp: 0, hf: 0, ap: 0, af: 0 });
  if (t.hp < 20 || t.ap < 20) return null;
  return { home: t.hf / t.hp, away: t.af / t.ap, matches: t.hp };
}
export const standingRow = (standings, id) => (standings || []).flat(2).find(r => r.team.id === id) || null;

/** Everything API-Football knows about one fixture. Failures are recorded as gaps, not hidden. */
export async function gather(f, standings) {
  const gaps = [], id = f.fixture.id, H = f.teams.home.id, A = f.teams.away.id;
  const get = (what, p) => p.then(r => r.response).catch(e => { gaps.push(`${what}: ${e.message}`); return []; });
  const [lastH, lastA, h2h, injuries, odds] = await Promise.all([
    get('Home recent matches', api('fixtures', { team: H, last: 10 }, 360)),
    get('Away recent matches', api('fixtures', { team: A, last: 10 }, 360)),
    get('Head-to-head', api('fixtures/headtohead', { h2h: `${H}-${A}`, last: 6 }, 1440)),
    get('Injuries', api('injuries', { fixture: id }, 60)),
    get('Odds', api('odds', { fixture: id }, 30)),
  ]);
  const ids = [...new Set([...lastH, ...lastA].map(x => x.fixture.id))];
  let details = [];
  for (let i = 0; i < ids.length; i += 20) details.push(...await get('Match statistics', api('fixtures', { ids: ids.slice(i, i + 20).join('-') }, 1440)));
  if (!details.length) details = [...lastH, ...lastA];
  const mine = t => details.filter(d => d.teams.home.id === t || d.teams.away.id === t);
  const ts = f.fixture.timestamp;
  const seen = new Set();
  const out = {
    home: teamSummary(matchRows(H, mine(H)).filter(r => r.ts < ts), ts), away: teamSummary(matchRows(A, mine(A)).filter(r => r.ts < ts), ts),
    h2h: h2h.filter(x => x.score.fulltime.home !== null && x.fixture.timestamp < ts).map(x => ({ date: x.fixture.date.slice(0, 10), home: x.teams.home.name, away: x.teams.away.name, score: `${x.score.fulltime.home}-${x.score.fulltime.away}` })),
    injuries: injuries.map(i => ({ team: i.team.id === H ? 'home' : 'away', player: i.player.name, type: i.player.type, reason: i.player.reason }))
      .filter(i => { const k = i.team + i.player; return seen.has(k) ? false : seen.add(k); }),
    standing: { home: standingRow(standings, H), away: standingRow(standings, A) },
    odds: odds[0]?.bookmakers || [], oddsUpdated: odds[0]?.update || null, gaps,
  };
  if (!out.odds.length) gaps.push('No pre-match odds published for this fixture');
  return out;
}

const geo = new Map();
export async function weather(city, country, iso) {
  if (!city) return null;
  try {
    const name = city.split(',')[0].trim();
    if (!geo.has(name)) geo.set(name, fetch(`https://geocoding-api.open-meteo.com/v1/search?count=5&name=${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(10000) }).then(r => r.json()));
    const hits = (await geo.get(name)).results || [];
    // Only accept a place in the right country; European cups list the country as "World".
    const g = country && country !== 'World' ? hits.find(h => h.country === country || (h.country === 'United Kingdom' && /England|Scotland|Wales/.test(country))) : hits[0];
    if (!g) return null;
    const day = iso.slice(0, 10);
    const w = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${g.latitude}&longitude=${g.longitude}&hourly=temperature_2m,precipitation,wind_speed_10m&timezone=UTC&start_date=${day}&end_date=${day}`, { signal: AbortSignal.timeout(10000) })).json();
    const i = w.hourly?.time.indexOf(new Date(iso).toISOString().slice(0, 13) + ':00');
    if (i === undefined || i < 0) return null;
    return { place: `${g.name}, ${g.country}`, tempC: w.hourly.temperature_2m[i], rainMm: w.hourly.precipitation[i], windKmh: w.hourly.wind_speed_10m[i], source: 'https://open-meteo.com' };
  } catch { return null; }
}
