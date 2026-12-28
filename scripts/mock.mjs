// Fake API-Football, weather and AI services with INVENTED teams. Used by the tests and the example page only.
import { scoreMatrix, goalWeights, countDist, countWeights, poisson } from '../engine/math.mjs';

let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const LEAGUES = [[39, 'Premier League', 'England'], [40, 'Championship', 'England'], [135, 'Serie A', 'Italy'], [88, 'Eredivisie', 'Netherlands'], [2, 'UEFA Champions League', 'World'], [3, 'UEFA Europa League', 'World'], [848, 'UEFA Europa Conference League', 'World'], [525, 'UEFA Champions League Women', 'World'], [45, 'FA Cup', 'England'], [698, 'FA Women\'s Cup', 'England'], [48, 'League Cup', 'England'], [41, 'League One', 'England'], [46, 'EFL Trophy', 'England'], [140, 'La Liga', 'Spain'], [143, 'Copa del Rey', 'Spain'], [78, 'Bundesliga', 'Germany'], [79, '2. Bundesliga', 'Germany'], [81, 'DFB Pokal', 'Germany'], [137, 'Coppa Italia', 'Italy'], [61, 'Ligue 1', 'France'], [62, 'Ligue 2', 'France'], [66, 'Coupe de France', 'France'], [94, 'Primeira Liga', 'Portugal'], [96, 'Taça de Portugal', 'Portugal'], [90, 'KNVB Beker', 'Netherlands'], [91, 'Eredivisie Women', 'Netherlands'], [144, 'Jupiler Pro League', 'Belgium'], [181, 'FA Cup', 'Scotland'], [182, 'Challenge Cup', 'Scotland'], [203, 'Süper Lig', 'Turkey'], [218, 'Bundesliga', 'Austria'], [103, 'Eliteserien', 'Norway'], [318, '1. Division', 'Cyprus'], [357, 'Premier Division', 'Ireland'], [9001, 'Premier League', 'Wales'], [9002, 'Serie A Women', 'Italy']];
const PAIRS = [[39, 'Harbour Athletic', 'Millbrook Town', 1.9, 0.9], [39, 'Kingsferry', 'Oldgate Rovers', 1.35, 1.3], [39, 'Eastmere', 'Thornwick City', 1.1, 1.75], [40, 'Coalbridge', 'Saltmarsh United', 1.55, 1.1], [40, 'Penhallow', 'Ashcombe', 1.45, 1.0], [135, 'Portovento', 'Castelbruno', 2.15, 0.75], [135, 'Rivalta', 'Montesole', 1.3, 1.05], [88, 'De Vliet', 'Noorderpoort', 2.3, 1.25], [88, 'Waterstad', 'Heideveld', 1.7, 1.45], [2, 'Atlético Marisma', 'Nordhavn FK', 2.0, 0.85], [39, 'Longreach', 'Fenwick Albion', 1.6, 1.2, 'PST']];
const BOOKS = ['Bookmaker A', 'Bookmaker B', 'Bookmaker C', 'Bookmaker D', 'Bookmaker E', 'Bookmaker F', 'Bookmaker G', 'Bookmaker H', 'Bookmaker I'];
const ids = {}; PAIRS.forEach((p, i) => { ids[p[1]] = 1000 + i * 2; ids[p[2]] = 1001 + i * 2; });
const season = { year: 2026, current: true };
const draw = l => { let u = rnd(), k = 0; for (; k < 9; k++) { u -= poisson(k, l); if (u < 0) break; } return k; };
const nameOf = id => Object.keys(ids).find(n => ids[n] === id) || `Opponent ${id}`;
const strength = id => { const p = PAIRS.find(x => ids[x[1]] === id || ids[x[2]] === id); return ids[p[1]] === id ? [p[3], p[4]] : [p[4], p[3]]; };

export function mockFetch({ date, hour = 18, flipAway = true, finished = false }) {
  const kick = i => Date.parse(`${date}T00:00:00+05:45`) / 1000 + (hour + (i % 5)) * 3600 + 900 * (i % 3);
  const past = new Map();
  const fixtures = PAIRS.map(([lg, a, b, , , st], i) => { const L = LEAGUES.find(l => l[0] === lg); return { fixture: { id: 5000 + i, timestamp: kick(i), date: new Date(kick(i) * 1000).toISOString(), status: { short: finished ? (st === 'PST' ? 'PST' : 'FT') : st || 'NS' }, venue: { name: `${a} Stadium`, city: 'Exampletown' } }, league: { id: lg, name: L[1], country: L[2], season: 2026, round: lg === 2 ? 'League Stage - 7' : 'Regular Season - 19' }, teams: { home: { id: ids[a], name: a }, away: { id: ids[b], name: b } }, goals: finished ? { home: 2, away: 1 } : { home: null, away: null }, score: { fulltime: finished ? { home: 2, away: 1 } : { home: null, away: null } } }; });
  const extra = { ...fixtures[0], fixture: { ...fixtures[0].fixture, id: 6000 }, league: { ...fixtures[0].league, id: 9001, name: 'Premier League', country: 'Wales' } }; // must be ignored
  const history = team => Array.from({ length: 10 }, (_, k) => {
    const id = team * 100 + k; if (past.has(id)) return past.get(id);
    const [f, a] = strength(team), home = k % 2 === 0, gf = draw(f), ga = draw(a), ts = kick(0) - (k + 1) * 6 * 86400, opp = 90000 + team + k;
    const st = (g, x, c) => [['expected_goals', (x * (0.8 + rnd() * .4)).toFixed(2)], ['Total Shots', Math.round(8 + x * 3 + rnd() * 3)], ['Shots on Goal', Math.round(2 + x * 1.5 + rnd() * 2)], ['Shots off Goal', 5], ['Blocked Shots', 3], ['Shots insidebox', 8], ['Ball Possession', `${c}%`], ['Passes %', '81%'], ['Corner Kicks', Math.round(3 + x * 1.4 + rnd() * 2)], ['Red Cards', null]].map(([type, value]) => ({ type, value }));
    const me = { id: team, name: nameOf(team) }, ot = { id: opp, name: `Opponent ${k + 1}` };
    const row = { fixture: { id, timestamp: ts, date: new Date(ts * 1000).toISOString(), status: { short: 'FT' } }, league: { name: 'League' }, teams: home ? { home: me, away: ot } : { home: ot, away: me }, score: { fulltime: home ? { home: gf, away: ga } : { home: ga, away: gf } }, statistics: [{ team: me, statistics: st(gf, f, 52) }, { team: ot, statistics: st(ga, a, 48) }], lineups: [{ team: me, formation: k % 3 ? '4-3-3' : '4-2-3-1', coach: { name: 'Example Coach' } }] };
    past.set(id, row); return row;
  });
  const odds = i => {
    const [, , , h, a] = PAIRS[i], m = scoreMatrix(h, a), corners = countDist(9.6, 1.25);
    const q = (s, d) => { const w = d ? countWeights(s, d) : goalWeights(s, m); return w.W / (w.W + w.L); };
    return BOOKS.map(name => {
      const mar = name === 'Bookmaker I' ? 1.035 : 1.05 + rnd() * .02;
      const price = p => Math.max(1.01, (1 / (p * mar)) * (1 + (rnd() - .5) * .07)).toFixed(2);
      const two = (nm, lines, mk, fmt) => ({ name: nm, values: lines.flatMap(l => fmt(l).map(([value, s, d]) => ({ value, odd: price(q({ market: mk, ...s }, d)) }))) });
      const ou = l => [[`Over ${l}`, { side: 'over', line: l }], [`Under ${l}`, { side: 'under', line: l }]];
      return { name, bets: [
        { name: 'Match Winner', values: ['Home', 'Draw', 'Away'].map(v => ({ value: v, odd: price(q({ market: '1X2', side: v.toLowerCase() })) })) },
        { name: 'Double Chance', values: [['Home/Draw', '1X'], ['Home/Away', '12'], ['Draw/Away', 'X2']].map(([v, s]) => ({ value: v, odd: price(q({ market: 'DC', side: s })) })) },
        { name: 'Home/Away', values: ['Home', 'Away'].map(v => ({ value: v, odd: price(q({ market: 'DNB', side: v.toLowerCase() })) })) },
        { name: 'Both Teams Score', values: ['Yes', 'No'].map(v => ({ value: v, odd: price(q({ market: 'BTTS', side: v.toLowerCase() })) })) },
        two('Goals Over/Under', [1.5, 2, 2.25, 2.5, 3.5], 'OU', ou), two('Total - Home', [.5, 1.5], 'TTH', ou), two('Total - Away', [.5, 1.5], 'TTA', ou),
        two('Asian Handicap', [-1.5, -1, -.75, -.5, -.25, 0, .5, 1], 'AH', l => [[`Home ${l > 0 ? '+' : ''}${l}`, { side: 'home', line: l }], [`Away ${(x => (x > 0 ? '+' : '') + x)(flipAway ? l : -l)}`, { side: 'away', line: -l }]]),
        two('Corners Over Under', [8.5, 9.5, 10.5], 'CORNERS', l => ou(l).map(x => [...x, corners])),
        { name: 'Exact Score', values: [{ value: '1:0', odd: '7.00' }] },
      ] };
    });
  };
  const standings = lg => [PAIRS.filter(p => p[0] === lg).flatMap(p => [p[1], p[2]]).map((n, i) => { const [f, a] = strength(ids[n]); return { rank: i + 1, team: { id: ids[n], name: n }, home: { played: 10, goals: { for: Math.round(f * 10), against: Math.round(a * 10) } }, away: { played: 9, goals: { for: Math.round(f * 8), against: Math.round(a * 9.5) } } }; })];
  const AI = {
    A: (d, i) => ({ fixture_confirmed: i !== 3, confirm_source: 'https://example.com/fixture', news: { home: { confirmed_absences: i % 3 ? [] : [{ player: 'Example Striker', reason: 'Hamstring', impact: 'Fewer goals from open play', source: 'https://example.com/news' }], reported_doubts: [], returning: [], expected_formation: '4-3-3' }, away: { confirmed_absences: [], reported_doubts: [{ player: 'Example Keeper', reason: 'Illness', source: 'javascript:alert(1)' }], returning: [], expected_formation: null } }, context: 'Example comment: regular league match, both sides on a normal week.', motivation: null, gaps: ['Line-ups not announced yet'], sources: [{ title: 'Example source', url: 'https://example.com/fixture', date: date }] }),
    B: () => ({ p_home: .5, p_draw: .26, p_away: .24, home_goals_adjustment: .02, away_goals_adjustment: 0, assessment: 'Example comment: the home side create more shots on target than they allow, and their recent goals match their xG.', regression: 'Example comment: no strong over or underperformance.', anomalies: [], limitations: ['Ten matches is a small sample'] }),
    C: (d, i) => ({ p_home: i === 1 ? .36 : .52, p_draw: i === 1 ? .3 : .25, p_away: i === 1 ? .34 : .23, home_goals_adjustment: .04, away_goals_adjustment: -.9, home: 'Example comment: presses high and attacks down both wings.', away: 'Example comment: defends deep and breaks quickly.', matchup: 'Example comment: the home side should win more corners, but space behind their full backs is a risk.', absences_effect: '', speculative: ['How high the home side will press'] }),
    D: (d, i) => ({ weakest_assumptions: ['Example: form came against weaker opponents.'], contradictions: [], possible_model_errors: ['Example: no fitted league parameter.'], missing_information: ['Confirmed line-ups'], unreliable_sources: [], vetoed_selections: i === 7 && d.candidates[0] ? [d.candidates[0].key] : [], confidence_penalty: i === 4 ? 1 : 0, verdict: 'Example comment: the case holds, but line-ups could change it.' }),
    E: (d, i) => ({ summary: 'Example comment: the home side have the stronger numbers and the market agrees. The main doubt is team selection.', most_supported_outcome: 'Home or draw', confidence: i % 4 === 1 ? 'MODERATE' : 'HIGH', disagreements: [], main_risks: ['Late changes to the line-ups.'], vetoed_selections: [], unresolved: ['Final line-ups'] }),
  };
  const calls = { ai: [], football: [] };
  const reply = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  const f = async (url, opt = {}) => {
    const u = new URL(url), g = k => u.searchParams.get(k);
    if (u.host === 'v3.football.api-sports.io') {
      calls.football.push(u.pathname + u.search);
      const ok = response => reply({ errors: [], response, paging: { current: 1, total: 1 } }), p = u.pathname.slice(1);
      if (p === 'leagues') return ok(LEAGUES.map(([id, name, c]) => ({ league: { id, name }, country: { name: c }, seasons: [season] })));
      if (p === 'standings') return ok(+g('league') === 2 ? [] : [{ league: { standings: standings(+g('league')) } }]);
      if (p === 'fixtures' && g('date')) return ok([...fixtures, extra]);
      if (p === 'fixtures' && g('ids')) return ok(g('ids').split('-').map(x => past.get(+x) || fixtures.find(y => y.fixture.id === +x)).filter(Boolean));
      if (p === 'fixtures' && g('team')) return ok(history(+g('team')));
      if (p === 'fixtures/headtohead') return ok([]);
      if (p === 'injuries') return ok([]);
      if (p === 'odds') { const i = +g('fixture') - 5000; return ok(i === 10 ? [] : [{ update: new Date().toISOString(), bookmakers: odds(i) }]); }
    }
    if (u.host.endsWith('open-meteo.com')) return reply({ results: [] });
    const body = JSON.parse(opt.body), text = JSON.stringify(body);
    const role = /MODEL A —/.test(text) ? 'A' : /MODEL B —/.test(text) ? 'B' : /MODEL C —/.test(text) ? 'C' : /MODEL D —/.test(text) ? 'D' : 'E';
    const user = body.input || body.contents?.[0].parts[0].text || body.messages.at(-1).content, data = JSON.parse(user.slice(5, user.indexOf('\nEND OF DATA')));
    const i = PAIRS.findIndex(p => p[1] === (data.match || data.facts.match).home); calls.ai.push({ role, host: u.host, user });
    const t = JSON.stringify(AI[role](data, i));
    if (u.host === 'api.openai.com') return reply({ output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: t, annotations: [] }] }], usage: { total_tokens: 900 } });
    if (u.host.startsWith('generativelanguage')) return reply({ candidates: [{ content: { parts: [{ text: '```json\n' + t + '\n```' }] } }], usageMetadata: { totalTokenCount: 900 } });
    if (u.host === 'api.anthropic.com') return reply({ content: [{ type: 'text', text: t }], stop_reason: 'end_turn', usage: { input_tokens: 700, output_tokens: 200 } });
    return reply({ choices: [{ message: { content: t } }], usage: { total_tokens: 900 }, search_results: [] });
  };
  return { fetch: f, calls };
}
