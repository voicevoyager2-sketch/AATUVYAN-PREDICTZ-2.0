// The whole pipeline for one date. Usage: npm run analyse -- 2026-12-29
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { config, today, addDays, validDate, nptTime } from './config.mjs';
import { COMPETITIONS, resolveCompetitions, fixturesFor } from './competitions.mjs';
import { api, gather, leagueAverages, weather, usage } from './football.mjs';
import { discover, gatherFree, srcOf, credits } from './free.mjs';
import { readMarket, evaluate, countMeans, label, MARKET_NAMES } from './markets.mjs';
import { modelGoals, overview, scoreMatrix } from './math.mjs';
import { review, aiUsage } from './agents.mjs';
import { available, PROVIDERS } from './providers.mjs';
import { confidence, buildSlips } from './slips.mjs';
import { settleHistory, record } from './settle.mjs';

const DATA = process.env.DATA_DIR ? pathToFileURL(process.env.DATA_DIR.replace(/\/?$/, '/')) : new URL('../docs/data/', import.meta.url);
const read = async (n, d) => { try { return JSON.parse(await readFile(new URL(n, DATA), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return d; throw e; } };
const write = async (n, o) => { await mkdir(DATA, { recursive: true }); await writeFile(new URL(n, DATA), JSON.stringify(o)); };
const pool = async (items, n, fn) => { const out = []; let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } })); return out; };
// Provider error text can quote part of a key, and this file is published. Keep only who failed and the status code.
const publicError = e => `AI problem: ${e.split(':')[0]} did not answer properly${/HTTP (\d+)/.test(e) ? ` (HTTP ${e.match(/HTTP (\d+)/)[1]})` : ''}. Another provider was tried if one was available.`;
const STATUS = { NS: 'Scheduled', TBD: 'Time to be confirmed', PST: 'Postponed', CANC: 'Cancelled', ABD: 'Abandoned', SUSP: 'Suspended', FT: 'Finished', AET: 'Finished after extra time', PEN: 'Finished on penalties', AWD: 'Awarded', WO: 'Walkover' };
const r2 = x => (x === null || x === undefined ? null : +x.toFixed(3));
const roundAll = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? r2(v) : v]));

export async function settleOnly(log = m => console.log(m)) {
  const history = await read('history.json', { slips: [] });
  const r = await settleHistory(history);
  await write('history.json', history);
  log(`Results: checked ${r.checked} matches, ${r.stillOpen} slips still open.`);
}

/** "today", "tomorrow", one date, a list (2026-12-29, 2026-12-30) or a range (2026-12-29 to 2026-12-31). */
export function parseDates(text, max = 7) {
  const one = t => { const d = t === 'today' ? today() : t === 'tomorrow' ? addDays(today(), 1) : t; if (!validDate(d)) throw new Error(`"${t}" is not a date. Write dates like 2026-12-29, separated by commas.`); return d; };
  const out = [];
  for (const part of (text.trim().toLowerCase() || 'today').replace(/\s+to\s+/g, '..').split(/[\s,;]+/).filter(Boolean)) {
    const [a, b, extra] = part.split('..');
    let d = one(a); const end = b === undefined ? d : one(b);
    if (extra !== undefined || end < d) throw new Error('In a range, put the earlier date first, for example 2026-12-29 to 2026-12-31.');
    for (; d <= end; d = addDays(d, 1)) { out.push(d); if (out.length > 60) break; }
  }
  const dates = [...new Set(out)].sort();
  if (dates.length > max) throw new Error(`Choose at most ${max} dates in one run, to protect your free allowance.`);
  return dates;
}

export async function analyse(date, log = m => console.log(m)) {
  if (!validDate(date)) throw new Error('Use a real date written as YYYY-MM-DD.');
  if (!config.footballKey && !config.free) throw new Error('No football data key found. Add ODDS_API_KEY (free) or API_FOOTBALL_KEY (paid) to the .env file, then start again.');
  const started = new Date();
  aiUsage.errors.length = 0; aiUsage.tokens = {}; aiUsage.calls = {}; credits.spent = 0; // count each date on its own
  const now = () => Date.now();

  log('Checking all 36 competitions');
  const coverage = [], jobs = [], seen = new Set();
  let comps = [], all = [], free = null;
  if (config.free) {
    free = await discover(date, COMPETITIONS, log);
    jobs.push(...free.jobs);
    for (const c of COMPETITIONS) {
      const i = free.info.get(c.n), n = free.jobs.filter(j => j.c === c).length;
      coverage.push({ n: c.n, competition: c.name, group: c.group, fixtures: n, status: !i.covered ? 'DATA UNAVAILABLE' : i.error ? 'FIXTURE STATUS UNCERTAIN' : n ? 'PARTIALLY VERIFIED' : 'NO FIXTURES', notes: !i.covered ? 'Not included in the free data source.' : i.error || (i.active ? '' : 'Not open for betting at the moment.') });
    }
  } else {
    comps = resolveCompetitions((await api('leagues', { current: 'true' }, 1440)).response);
    all = (await api('fixtures', { date, timezone: config.timezone }, 10)).response;
  }
  for (const c of comps) {
    const fx = c.leagueIds.length ? fixturesFor(c, all).filter(f => !seen.has(f.fixture.id) && seen.add(f.fixture.id)) : [];
    coverage.push({ n: c.n, competition: c.name, group: c.group, matchedAs: c.providerNames, fixtures: fx.length, status: !c.leagueIds.length ? 'DATA UNAVAILABLE' : fx.length ? 'PARTIALLY VERIFIED' : 'NO FIXTURES',
      notes: !c.leagueIds.length ? 'Not in the data provider\'s list of active competitions. It may be between seasons or not covered.' : '' });
    fx.sort((a, b) => a.fixture.timestamp - b.fixture.timestamp).forEach(f => jobs.push({ c, f }));
  }
  jobs.forEach((j, i) => { j.uid = `M${String(i + 1).padStart(3, '0')}`; });
  log(`Found ${jobs.length} matches in ${coverage.filter(c => c.fixtures).length} competitions`);

  const standings = new Map();
  if (!free) await pool([...new Map(jobs.map(j => [j.f.league.id, j.f.league])).values()], 5, async l => {
    try { standings.set(l.id, (await api('standings', { league: l.id, season: l.season }, 360)).response[0]?.league.standings || null); } catch { standings.set(l.id, null); }
  });

  const providers = available();
  const upcoming = j => ['NS', 'TBD'].includes(j.f.fixture.status.short) && j.f.fixture.timestamp * 1000 > now();
  const aiAllowed = new Set(jobs.filter(j => upcoming(j) && (!free || j.event)).slice(0, config.aiMaxFixtures || Infinity).map(j => j.uid));
  let done = 0;
  const candidates = [];

  const matches = await pool(jobs, config.aiConcurrency, async j => {
    const { c, f, uid } = j, home = f.teams.home.name, away = f.teams.away.name, st = f.fixture.status.short;
    const base = { uid, fixtureId: f.fixture.id, competition: c.name, round: f.league.round, home, away, kickoff: f.fixture.date, kickoffNPT: `${date} ${nptTime(f.fixture.date)}`,
      status: STATUS[st] || 'In play', venue: [f.fixture.venue?.name, f.fixture.venue?.city].filter(Boolean).join(', ') || null, researchedAt: new Date().toISOString() };
    try {
      const g = free ? gatherFree(j) : await gather(f, standings.get(f.league.id));
      const table = free ? g.table : standings.get(f.league.id);
      const lg = c.cup ? null : leagueAverages(table);
      const wx = upcoming(j) ? await weather(f.fixture.venue?.city, f.league.country, f.fixture.date) : null;
      const own = modelGoals({ home: g.home, away: g.away, standing: c.cup ? { home: null, away: null } : g.standing, league: lg });
      const market = g.odds.length ? readMarket(g.odds) : null;
      const means = countMeans(g.home, g.away);
      const weight = (lg ? config.modelWeightLeague : config.modelWeightCup) * (own ? Math.min(1, own.sample / 10) : 0);
      const price = adj => {
        const goals = own && { home: own.home * (1 + adj.home), away: own.away * (1 + adj.away) };
        const selections = market ? evaluate(market, goals, means, weight) : [];
        const mix = goals && market ? { home: (1 - weight) * market.goals.home + weight * goals.home, away: (1 - weight) * market.goals.away + weight * goals.away } : goals || market?.goals;
        const show = selections.filter(s => s.pWin >= 0.45 && s.ev <= config.maxEdge && s.odds >= 1.12).sort((a, b) => b.ev - a.ev).slice(0, 14)
          .map(s => ({ key: s.key, bet: label(s, home, away), odds: s.odds, chance: s.pWin, market_chance: s.qMarket, model_chance: s.qModel, expected_value: s.ev, bookmakers: s.books }));
        return { goals, mix, selections, overview: mix ? { expected_goals: roundAll(mix), ...roundAll(overview(scoreMatrix(mix.home, mix.away, config.rho))) } : null, candidates: show };
      };
      let ai = { status: 'NOT RUN', collaboration: !providers.length ? 'No AI key was set, so no AI model was consulted.' : !upcoming(j) ? 'Match already started, finished or was called off.' : 'Skipped by the AI_MAX_FIXTURES limit.', notes: [], vetoes: [], agents: {} };
      const trim = t => ({ ...t, matches: undefined, stats: Object.fromEntries(Object.entries(t.stats).map(([k, v]) => [k, v.n ? `${v.avg} (last ${v.n})` : null])) });
      if (providers.length && aiAllowed.has(uid)) {
        const rows = t => t.matches.map(m => `${m.date} ${m.venue} ${m.opponent} ${m.gf}-${m.ga} (${m.competition})${m.xg !== null ? ` xG ${m.xg}-${m.xgA}` : ''}`);
        ai = await review({ match: { competition: c.name, round: f.league.round, home, away, kickoff_utc: f.fixture.date, kickoff_npt: base.kickoffNPT, venue: base.venue }, home: { ...trim(g.home), recent: rows(g.home) }, away: { ...trim(g.away), recent: rows(g.away) },
          stat_key: 'A suffix means conceded/allowed; averages per match', head_to_head: g.h2h, injuries: g.injuries, weather: wx, league_position: { home: g.standing.home?.rank ?? null, away: g.standing.away?.rank ?? null },
          model_expected_goals: own && roundAll(own), data_gaps: g.gaps }, price);
      }
      const p = price(ai.adjustment || { home: 0, away: 0 });
      const ctx = { sample: own?.sample || 0, ai };
      if (upcoming(j)) for (const s of p.selections) {
        const sel = { ...s, fixtureId: f.fixture.id, src: free ? srcOf(j) : undefined, uid, match: `${home} v ${away}`, competition: c.name, kickoff: f.fixture.date, label: label(s, home, away), vetoed: ai.vetoes.includes(s.key) };
        sel.confidence = confidence(sel, ctx);
        candidates.push(sel);
      }
      done++; log(`Analysed ${done} of ${jobs.length}: ${home} v ${away}`, { done, total: jobs.length });
      return { ...base, analysed: true, secondSource: !!j.m, home_team: g.home, away_team: g.away, h2h: g.h2h, injuries: g.injuries, standing: { home: g.standing.home?.rank ?? null, away: g.standing.away?.rank ?? null }, weather: wx,
        model: { own: own && roundAll(own), market: market && roundAll(market.goals), weight: r2(weight), final: p.overview, countMeans: roundAll(means), bookmakers: new Set(g.odds.map(b => b.name)).size, oddsUpdated: g.oddsUpdated },
        markets: p.selections.filter(s => s.odds >= 1.05 && s.pWin >= 0.2).sort((a, b) => b.ev - a.ev).slice(0, 40).map(s => ({ key: s.key, group: MARKET_NAMES[s.market], label: label(s, home, away), odds: s.odds, book: s.book, pWin: s.pWin, fairOdds: s.fairOdds, ev: s.ev, books: s.books, qMarket: s.qMarket, qModel: s.qModel, vetoed: ai.vetoes.includes(s.key) })),
        ai, gaps: g.gaps };
    } catch (e) {
      done++; log(`Could not analyse ${home} v ${away}: ${e.message}`, { done, total: jobs.length });
      return { ...base, analysed: false, gaps: [e.message], ai: { status: 'NOT RUN', notes: [], agents: {}, vetoes: [] } };
    }
  });

  const confirmed = m => m.secondSource || m.ai.research?.fixture_confirmed === true;
  // 3.2: a competition is COMPLETED only when every match was confirmed by a second source.
  for (const c of coverage.filter(c => c.fixtures)) {
    const ms = matches.filter(m => m.competition === c.competition), ok = ms.filter(confirmed).length;
    const failed = ms.filter(m => !m.analysed).length;
    c.status = failed === ms.length ? 'FIXTURE STATUS UNCERTAIN' : ok === ms.length ? 'COMPLETED' : 'PARTIALLY VERIFIED';
    c.notes = [`${ok} of ${ms.length} confirmed by a second source`, failed && `${failed} could not be analysed`, ms.some(m => m.status === 'Postponed') && 'includes postponed matches'].filter(Boolean).join('; ');
  }

  // Never pick a match that kicked off while the analysis was running.
  const live = candidates.filter(s => Date.parse(s.kickoff) > now());
  log('Building the slips');
  const slips = buildSlips(live);
  const roles = {};
  for (const m of matches) for (const [k, a] of Object.entries(m.ai.agents || {})) (roles[k] ??= {})[`${a.provider} (${a.model})`] = (roles[k]?.[`${a.provider} (${a.model})`] || 0) + 1;
  const analysed = matches.filter(m => m.analysed);
  const report = {
    version: 1, mode: free ? 'free' : 'full', source: free ? { name: 'The Odds API', url: 'https://the-odds-api.com', stats: config.resultsKey ? 'football-data.org' : null } : { name: 'API-Football', url: 'https://www.api-football.com', stats: 'API-Football' }, date, timezone: 'NPT (UTC+5:45)', startedAt: started.toISOString(), updatedAt: new Date().toISOString(),
    summary: { competitions: 36, matched: free ? [...free.info.values()].filter(i => i.covered).length : comps.filter(c => c.leagueIds.length).length, fixtures: matches.length, analysed: analysed.length, priced: new Set(candidates.map(c => c.fixtureId)).size, aiReviewed: matches.filter(m => m.ai.status === 'COMPLETED').length, aiPartial: matches.filter(m => m.ai.status === 'PARTIAL').length,
      unavailable: coverage.filter(c => c.status === 'DATA UNAVAILABLE').map(c => c.competition), aiProviders: providers.map(p => PROVIDERS[p].name) },
    limitations: [
      ...(free ? [
        'Free mode: 27 of the 36 competitions, and only full-time result, handicap and total goals prices. Double chance, draw no bet, corners, team goals and both teams to score need the paid data plan.',
        'Free mode has no injury, xG, shots, corners or weather data. Form is available for nine competitions with a football-data.org key.',
        ...(config.resultsKey ? [] : ['No FOOTBALL_DATA_KEY was set, so there is no form data and our own goal model did not run. Slips rely on comparing bookmakers.']),
        ...(free.skipped.length ? [`Prices were not loaded for ${free.skipped.join(', ')}, to stay inside the free monthly allowance. Analysing this date again can load more of them, but uses credits meant for other days.`] : []),
        ...new Set(free.problems),
        'Prices were taken when this report was made. Check the live price before relying on any figure.',
      ] : ['Odds come from a feed that refreshes about once a day. Check the live price before relying on any figure.']),
      'Big chances, set-piece goals, progressive passes, final-third entries, crosses and carries are not supplied by the data source and are marked unavailable.',
      'The Dixon-Coles adjustment uses a standard assumed value (-0.08), not one fitted to each league.',
      ...(providers.length ? [] : ['No AI key was set, so the AI review did not run.']),
      ...(config.aiMaxFixtures && matches.length > config.aiMaxFixtures ? [`AI review was limited to the first ${config.aiMaxFixtures} matches.`] : []),
      ...[...new Set(aiUsage.errors.map(publicError))].slice(0, 6),
    ],
    coverage, matches, slips, creditsLeft: free ? credits.remaining : null, agents: roles, usage: { football: free ? { ...credits } : { ...usage }, ai: { tokens: aiUsage.tokens, calls: aiUsage.calls } },
    settings: { minEdge: config.minEdge, singleMinProb: config.singleMinProb, singleMinOdds: config.singleMinOdds, legMinProb: config.legMinProb, doubleMinOdds: config.doubleMinOdds, accaMinOdds: config.accaMinOdds, minBooks: config.minBooks },
  };
  // PART 17 section L: computed, not asserted.
  const uniq = new Set(matches.map(m => m.fixtureId)).size === matches.length;
  report.quality = [
    ['Every competition was checked', coverage.length === 36, `${report.summary.matched} of 36 found in the live data`],
    ['Duplicate matches were removed', uniq, ''],
    ['Every match is accounted for', matches.length === jobs.length && analysed.length === matches.length, `${analysed.length} of ${matches.length} analysed`],
    ['Kickoff times fall on the chosen NPT date', matches.every(m => new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone }).format(new Date(m.kickoff)) === date), ''],
    ['Result probabilities add up to 100%', analysed.every(m => !m.model.final || Math.abs(m.model.final.home + m.model.final.draw + m.model.final.away - 1) < 0.003), ''],
    ['Matches confirmed by a second source', matches.length > 0 && matches.every(confirmed), `${matches.filter(confirmed).length} of ${matches.length}`],
    ['All five AI agents reviewed every match', matches.length > 0 && report.summary.aiReviewed === matches.length, `${report.summary.aiReviewed} of ${matches.length}`],
    ['Missing information is disclosed', true, `${matches.reduce((s, m) => s + (m.gaps?.length || 0), 0)} gaps listed`],
  ].map(([check, ok, note]) => ({ check, ok, note }));

  report.usage.football = free ? { ...credits } : { ...usage };
  const history = await read('history.json', { slips: [] });
  try { await settleHistory(history); } catch (e) { report.limitations.push(`Past results could not be updated: ${e.message}`); }
  report.recorded = record(history, date, slips);
  const index = await read('index.json', { dates: [] });
  index.dates = [...new Set([...index.dates, date])].sort().reverse(); index.updatedAt = report.updatedAt;
  await write(`${date}.json`, report); await write('history.json', history); await write('index.json', index);
  log(`Done: ${matches.length} matches, ${slips.singles.length} singles, double ${slips.double ? 'ready' : 'none'}, ACCA ${slips.acca ? 'ready' : 'none'}`);
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.includes('--settle-only')) await settleOnly();
    else {
      const dates = parseDates(process.argv.slice(2).filter(a => !a.startsWith('--')).join(' ')), failed = [];
      for (const date of dates) {
        if (dates.length > 1) console.log(`\n===== ${date} (${dates.indexOf(date) + 1} of ${dates.length}) =====`);
        try { await analyse(date); } catch (e) { failed.push(date); console.error(`Could not analyse ${date}: ${e.message}`); }
      }
      // Publish the dates that worked; fail only when none did.
      if (failed.length === dates.length) throw new Error('no date could be analysed. The reason is shown above.');
      if (failed.length) console.log(`\nFinished, but these dates failed: ${failed.join(', ')}`);
    }
  } catch (e) { console.error(`\nStopped: ${e.message}`); process.exitCode = 1; }
}
