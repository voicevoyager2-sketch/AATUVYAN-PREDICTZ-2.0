// All text is inserted with textContent, so nothing from an AI or data feed can run as code.
const $ = s => document.querySelector(s);
const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) { if (v === null || v === undefined || v === false) continue; if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v === true ? '' : v); }
  el.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false));
  return el;
};
const pct = (x, d = 0) => (x === null || x === undefined ? 'unavailable' : `${(x * 100).toFixed(d)}%`);
const signed = (x, d = 1) => `${x >= 0 ? '+' : '\u2212'}${Math.abs(x).toFixed(d)}`;
const money = x => x.toLocaleString('en-US', { maximumFractionDigits: 2 });
const TZ = 'Asia/Kathmandu';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const shift = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const long = d => new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'));
const time = iso => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(new Date(iso));
const stamp = iso => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: TZ }).format(new Date(iso)) + ' NPT';
const store = { get: (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
const safe = u => { try { return ['https:', 'http:'].includes(new URL(u).protocol) ? u : null; } catch { return null; } };
const ext = (u, t) => (safe(u) ? h('a', { href: u, target: '_blank', rel: 'noopener noreferrer nofollow' }, t || new URL(u).hostname) : t || '');
const table = (cap, head, rows, right = []) => h('div', { class: 'scroll', tabindex: 0, role: 'region', 'aria-label': cap || 'Table' }, h('table', {}, cap && h('caption', {}, cap),
  h('thead', {}, h('tr', {}, head.map((x, i) => h('th', { scope: 'col', class: right.includes(i) && 'r' }, x)))),
  h('tbody', {}, rows.map(r => h('tr', {}, r.map((x, i) => (i ? h('td', { class: right.includes(i) && 'r' }, x ?? 'unavailable') : h('th', { scope: 'row' }, x ?? ''))))))));
const bullets = a => (a?.length ? h('ul', {}, a.map(x => h('li', {}, x))) : h('p', { class: 'meta' }, 'None recorded.'));

const state = { date: null, report: null, history: { slips: [] }, dates: [], stake: Math.max(1, +store.get('stake', 100) || 100), local: false, loading: false };
const getJson = async f => { const r = await fetch(`data/${f}?t=${Date.now()}`, { cache: 'no-store' }); if (r.status === 404) return null; if (!r.ok) throw new Error(`Could not load ${f} (${r.status})`); return r.json(); };
const notice = (msg, bad, prog) => $('#status').replaceChildren(...(msg ? [h('div', { class: `notice${bad ? ' bad' : ''}` }, msg, prog?.total ? h('progress', { max: prog.total, value: prog.done || 0 }) : null)] : []));

/* ---------- slips ---------- */
function slipView(s, title) {
  const value = s.grade === 'VALUE', ret = state.stake * s.odds, exp = state.stake * s.ev, one = s.legs.length === 1;
  return h('article', { class: `slip${value ? '' : ' noedge'}` },
    h('header', {}, h('span', { class: 'grade' }, value ? 'Value found' : s.ev > 0 ? 'Failed the checks' : 'No value at this price'), h('span', { class: 'bigodds', 'aria-label': `${title} odds ${s.odds.toFixed(2)}` }, s.odds.toFixed(2))),
    s.legs.map(l => h('div', { class: 'leg' },
      h('div', { class: 'top' }, h('span', { class: 'pick' }, l.label), !one && h('span', { class: 'odds' }, l.odds.toFixed(2))),
      h('p', {}, h('a', { href: `#match-${l.uid}` }, l.match)),
      h('p', { class: 'sub' }, `${time(l.kickoff)} NPT, ${l.competition}`),
      h('p', { class: 'sub' }, `${pct(l.pWin)} chance to win${l.pPush > .01 ? `, ${pct(l.pPush)} stake back` : ''}. ${l.minOdds <= l.odds ? `Only worth it at ${l.minOdds.toFixed(2)} or higher.` : `Fair odds would be ${l.fairOdds.toFixed(2)}.`}`))),
    h('dl', { class: 'sums' },
      h('dt', {}, one ? 'Best price at' : 'All legs at'), h('dd', {}, s.legs[0].book),
      !one && [h('dt', {}, 'Chance all win'), h('dd', {}, pct(s.pWin))],
      h('dt', {}, 'Confidence'), h('dd', {}, s.confidence[0] + s.confidence.slice(1).toLowerCase()),
      h('dt', {}, `Pays back on ${money(state.stake)}`), h('dd', {}, money(ret)),
      h('dt', {}, 'Average result per bet'), h('dd', { class: exp >= 0 ? 'pos' : 'neg' }, signed(exp, 2))));
}
function slipsView() {
  const r = state.report;
  if (!r) return emptyDay();
  const { singles, double, acca } = r.slips, all = [...singles, ...(double ? [double] : []), ...(acca ? [acca] : [])];
  const outlay = all.length * state.stake, shared = r.slips.shared.map(id => r.matches.find(m => m.fixtureId === id)).filter(Boolean);
  const col = (title, sub, items, note) => h('section', { class: 'col' }, h('h2', {}, title), h('p', {}, sub), note && h('p', { class: items.length ? '' : 'empty' }, note), items.map(s => slipView(s, title)));
  return h('div', {},
    h('div', { class: 'lead' },
      h('div', {}, h('h2', {}, long(r.date)), h('p', {}, `${r.summary.analysed} of ${r.summary.fixtures} matches analysed. ${r.summary.aiReviewed ? `${r.summary.aiReviewed} reviewed by all five AI agents. ` : r.summary.aiPartial ? `${r.summary.aiPartial} partly reviewed by AI. ` : 'The AI review did not run. '}Updated ${stamp(r.updatedAt)}.`), r.mode === 'free' ? h('p', {}, `Free mode: fewer competitions and markets.${r.creditsLeft !== null ? ` ${r.creditsLeft} free credits left this month.` : ''} `, h('a', { href: '#sec-A' }, 'See what is missing')) : null),
      h('label', { class: 'stake' }, 'Stake per slip', h('input', { type: 'number', min: 1, step: 'any', inputmode: 'decimal', value: state.stake, onchange: e => { const v = +e.target.value; if (v > 0) { state.stake = v; store.set('stake', v); render(); } } }))),
    h('div', { class: 'columns' },
      col('Singles', 'Up to four separate bets, ranked by value and win chance.', singles, r.slips.singlesNote),
      col('Double', `Two likely results, combined odds of ${r.settings.doubleMinOdds} or more.`, double ? [double] : [], r.slips.doubleNote),
      col('ACCA', `Three or more likely results, combined odds of ${r.settings.accaMinOdds} or more.`, acca ? [acca] : [], r.slips.accaNote)),
    all.length ? h('p', {}, `Betting ${money(state.stake)} on every slip costs ${money(outlay)} in total. "Average result per bet" is what each bet would gain or lose on average if you could repeat it many times. A single day can still lose everything.`) : null,
    shared.length ? h('p', {}, `These matches appear in more than one slip, so those slips can lose together: ${shared.map(m => `${m.home} v ${m.away}`).join('; ')}.`) : null);
}
function emptyDay() {
  const near = state.dates.filter(d => d !== state.date).slice(0, 6);
  return h('div', { class: 'empty' }, h('h2', {}, long(state.date)), h('p', { style: 'margin-top:.8rem' }, 'This date has not been analysed yet. Press "Analyse this date" to load the matches, run the AI review and build the slips.'),
    near.length ? h('p', {}, 'Dates already analysed: ', near.map((d, i) => [i ? ', ' : '', h('a', { href: '#slips', onclick: () => setDate(d) }, d)])) : null,
    h('p', {}, h('a', { href: '?demo#slips' }, 'See an example day'), ' with invented teams.'));
}

/* ---------- report, sections A to L ---------- */
const STAT_ROWS = [['Expected goals (xG)', 'xg'], ['Expected goals against (xGA)', 'xgA'], ['Shots', 'shots'], ['Shots conceded', 'shotsA'], ['Shots on target', 'sot'], ['Shots on target conceded', 'sotA'], ['Shots off target', 'shotsOff'], ['Blocked shots', 'blocked'], ['Shots inside the box', 'insideBox'], ['Possession %', 'possession'], ['Pass accuracy %', 'passPct'], ['Corners won', 'corners'], ['Corners conceded', 'cornersA'], ['Red cards', 'red']];
const statCell = s => (s && s.n ? `${s.avg} (${s.n} matches)` : 'unavailable');
const absences = (t, name, inj) => [h('p', {}, h('b', {}, name)),
  !t ? h('p', { class: 'meta' }, 'The research agent did not run for this match.') : [
  h('p', {}, 'Confirmed: ', t?.confirmed?.length ? t.confirmed.map((p, i) => [i ? '; ' : '', `${p.player}${p.reason ? `, ${p.reason}` : ''}${p.impact ? ` (${p.impact})` : ''} `, p.source && ext(p.source)]) : 'none found by the research agent.'),
  h('p', {}, 'Reported or doubtful: ', t?.reported?.length ? t.reported.map((p, i) => [i ? '; ' : '', `${p.player}${p.reason ? `, ${p.reason}` : ''} `, p.source && ext(p.source)]) : 'none found by the research agent.')],
  h('p', {}, 'Data feed: ', inj.length ? inj.map(p => `${p.player} (${p.type}${p.reason ? `: ${p.reason}` : ''})`).join('; ') : 'no entries.')];
function matchBody(m) {
  if (!m.analysed) return [h('p', {}, 'This match could not be analysed.'), bullets(m.gaps)];
  const H = m.home_team, A = m.away_team, ai = m.ai, f = m.model.final, res = ai.research, form = t => `${t.results || 'none'}`;
  const row = (n, k, s = x => x) => [n, s(H.last5[k]), s(A.last5[k]), s(H.last10[k]), s(A.last10[k])];
  const ven = t => (t.played ? `${t.results}, ${t.goalsFor}-${t.goalsAgainst} goals` : 'unavailable');
  return [
    h('p', { class: 'meta' }, `${[m.competition, m.round].filter(Boolean).join(', ')}. Kickoff ${m.kickoffNPT} NPT. ${m.venue || 'Venue unavailable'}. Researched ${stamp(m.researchedAt)}.`),
    ai.final?.summary && h('p', {}, h('b', {}, 'Verdict. '), ai.final.summary, ` Confidence: ${ai.final.confidence.toLowerCase()}.`),
    h('h4', {}, 'A. Recent form'),
    table('', ['', `${m.home}, last 5`, `${m.away}, last 5`, `${m.home}, last 10`, `${m.away}, last 10`], [row('Results, newest first', 'results'), row('Goals scored', 'goalsFor'), row('Goals conceded', 'goalsAgainst'), row('Average scored', 'avgFor'), row('Average conceded', 'avgAgainst'), row('Clean sheets', 'cleanSheets'), row('Did not score', 'failedToScore'), row('Over 2.5 goals', 'over25'), row('Both teams scored', 'btts')]),
    h('p', {}, `${m.home} at home: ${ven(H.home)}. ${m.away} away: ${ven(A.away)}.`),
    m.h2h.length ? h('p', {}, 'Head to head: ', m.h2h.map(x => `${x.date} ${x.home} ${x.score} ${x.away}`).join('; '), '.') : h('p', {}, 'No recent head-to-head meetings found.'),
    h('h4', {}, 'B. Advanced statistics'),
    table(`Average per match, last 10. Source: ${state.report.source?.stats || 'none available'}`, ['', m.home, m.away], [...STAT_ROWS.map(([n, k]) => [n, statCell(H.stats[k]), statCell(A.stats[k])]), ['Big chances', 'unavailable', 'unavailable'], ['Goals scored minus xG', H.finishingVsXg === null ? 'unavailable' : signed(H.finishingVsXg, 2), A.finishingVsXg === null ? 'unavailable' : signed(A.finishingVsXg, 2)]]),
    h('h4', {}, 'C. Tactical analysis'),
    h('p', {}, `Formations used: ${m.home} ${H.formations.join(', ') || 'unavailable'}; ${m.away} ${A.formations.join(', ') || 'unavailable'}.`),
    ai.tactical ? [h('p', {}, h('b', {}, `${m.home}: `), ai.tactical.home), h('p', {}, h('b', {}, `${m.away}: `), ai.tactical.away), h('p', {}, h('b', {}, 'Matchup: '), ai.tactical.matchup), ai.tactical.speculative.length ? [h('p', {}, 'Marked as speculative by the agent:'), bullets(ai.tactical.speculative)] : null] : h('p', { class: 'meta' }, 'The tactics agent did not run for this match.'),
    h('h4', {}, 'D. Player availability'), absences(res?.news.home, m.home, m.injuries.filter(i => i.team === 'home')), absences(res?.news.away, m.away, m.injuries.filter(i => i.team === 'away')),
    h('h4', {}, 'E. Match context'),
    h('p', {}, `Rest: ${m.home} ${H.restDays ?? 'unknown'} days, ${m.away} ${A.restDays ?? 'unknown'} days. Matches in the last 14 days: ${H.matchesLast14Days} and ${A.matchesLast14Days}. League position: ${m.standing.home ?? 'n/a'} and ${m.standing.away ?? 'n/a'}. ${m.weather ? `Weather forecast in ${m.weather.place}: ${m.weather.tempC}°C, ${m.weather.rainMm} mm rain, wind ${m.weather.windKmh} km/h.` : 'Weather unavailable.'}${H.managerChanged || A.managerChanged ? ` More than one coach in the last 10 matches: ${[H.managerChanged && m.home, A.managerChanged && m.away].filter(Boolean).join(' and ')}.` : ''}`),
    res?.context && h('p', {}, res.context), res?.motivation && h('p', {}, res.motivation),
    h('h4', {}, 'F. Statistical assessment'),
    ai.statistical ? [h('p', {}, ai.statistical.assessment), ai.statistical.regression && h('p', {}, ai.statistical.regression)] : h('p', { class: 'meta' }, 'The statistics agent did not run for this match.'),
    m.markets.length ? table('Prices checked, best value first', ['Selection', 'Market', 'Odds', 'Fair odds', 'Win chance', 'Value'], m.markets.slice(0, 20).map(s => [s.label + (s.vetoed ? ' (rejected by AI review)' : ''), s.group, `${s.odds.toFixed(2)} ${s.book}`, s.fairOdds.toFixed(2), pct(s.pWin), signed(s.ev * 100) + '%']), [2, 3, 4, 5]) : h('p', {}, 'No usable bookmaker prices were found.'),
    h('h4', {}, 'G. Model assessment'),
    f ? [h('div', { class: 'probs', role: 'img', 'aria-label': `Home win ${pct(f.home)}, draw ${pct(f.draw)}, away win ${pct(f.away)}` }, [['h', f.home, 'Home'], ['d', f.draw, 'Draw'], ['a', f.away, 'Away']].map(([c, p, n]) => h('span', { class: c, style: `flex:${p} 1 0` }, `${n} ${pct(p)}`))),
      h('p', {}, `Expected goals ${f.expected_goals.home.toFixed(2)} to ${f.expected_goals.away.toFixed(2)}. Over 1.5: ${pct(f.over15)}. Over 2.5: ${pct(f.over25)}. Over 3.5: ${pct(f.over35)}. Both score: ${pct(f.btts)}. Likeliest scores: ${f.topScores.map(s => `${s.score} (${pct(s.p)})`).join(', ')}.`),
      h('p', {}, `Built from: our own model ${m.model.own ? `${m.model.own.home.toFixed(2)} to ${m.model.own.away.toFixed(2)}, league average ${m.model.own.leagueAverage.toLowerCase()}` : 'not available (too few matches)'}; market prices ${m.model.market ? `${m.model.market.home.toFixed(2)} to ${m.model.market.away.toFixed(2)} from ${m.model.bookmakers} bookmakers` : 'not available'}. ${m.model.own && m.model.market ? `Our model counts for ${pct(m.model.weight)} of the blend.` : 'Only one of the two was available, so treat this with more caution.'}${ai.adjustment ? ` AI adjustment to expected goals: home ${signed(ai.adjustment.home * 100)}%, away ${signed(ai.adjustment.away * 100)}%.` : ''}`)] : h('p', {}, 'Not enough data for a reliable probability.'),
    h('h4', {}, 'H. Risks and uncertainty'), ai.final && bullets(ai.final.main_risks), ai.review && h('p', {}, h('b', {}, 'Adversarial review. '), ai.review.verdict), bullets([...(ai.notes || []), ...m.gaps, ...(res?.gaps || [])]),
    h('p', { class: 'meta' }, ai.collaboration, Object.entries(ai.agents).length ? ` ${Object.entries(ai.agents).map(([k, a]) => `Agent ${k}: ${a.provider} ${a.model}`).join('; ')}.` : ''),
    h('h4', {}, 'I. Sources'), h('ul', {}, h('li', {}, state.report.mode === 'free' ? 'Matches and odds: ' : 'Fixtures, statistics, injuries and odds: ', ext(state.report.source?.url || 'https://www.api-football.com', state.report.source?.name || 'API-Football'), state.report.mode === 'free' && m.secondSource ? [', results: ', ext('https://www.football-data.org', 'football-data.org')] : '', m.model.oddsUpdated ? `, odds updated ${stamp(m.model.oddsUpdated)}` : ''), m.weather && h('li', {}, 'Weather: ', ext(m.weather.source, 'Open-Meteo')), (res?.sources || []).map(s => h('li', {}, ext(s.url, s.title), s.date ? `, ${s.date}` : ''))),
  ];
}
function matchItem(m) {
  const d = h('details', { class: 'match', id: `match-${m.uid}`, 'data-q': `${m.home} ${m.away} ${m.uid}`.toLowerCase(), 'data-c': m.competition },
    h('summary', {}, h('span', { class: 'meta' }, m.uid), h('b', {}, `${m.home} v ${m.away}`), h('span', { class: 'meta' }, `${time(m.kickoff)}, ${m.competition}${m.status === 'Scheduled' ? '' : `, ${m.status.toLowerCase()}`}`)));
  d.addEventListener('toggle', () => { if (d.open && d.children.length === 1) d.append(h('div', { class: 'body' }, matchBody(m))); });
  return d;
}
const slipLine = s => [s.legs.map(l => `${l.label} (${l.match})`).join(' + '), s.odds.toFixed(2), pct(s.pWin), signed(s.ev * 100) + '%', s.confidence.toLowerCase()];
function reportView() {
  const r = state.report;
  if (!r) return emptyDay();
  const S = r.summary, ms = r.matches, ok = ms.filter(m => m.analysed), st = (t, k) => (t.stats[k]?.n ? t.stats[k].avg : null);
  const sec = (l, t, ...k) => ({ id: `sec-${l}`, name: `${l}. ${t}`, el: h('section', { class: 'sec', id: `sec-${l}` }, h('h2', {}, `${l}. ${t}`), k) });
  const list = h('div', {}, ms.map(matchItem));
  const filter = () => { const q = $('#q').value.toLowerCase(), c = $('#comp').value; for (const d of list.children) d.hidden = !((!q || d.dataset.q.includes(q)) && (!c || d.dataset.c === c)); };
  const col = (t, k) => [t, ...k];
  const { singles, double, acca } = r.slips, ranked = [...singles, ...(double ? [double] : []), ...(acca ? [acca] : [])].sort((a, b) => ({ HIGH: 3, MODERATE: 2, LOW: 1 }[b.confidence] || 0) - ({ HIGH: 3, MODERATE: 2, LOW: 1 }[a.confidence] || 0) || b.ev - a.ev);
  const picks = [...new Set(ranked.flatMap(s => s.legs.map(l => l.uid)))].map(u => ms.find(m => m.uid === u));
  const pickNotes = m => h('div', {}, h('h4', {}, `${m.uid} ${m.home} v ${m.away}`), h('p', {}, m.ai.final?.summary || `Last five: ${m.home} ${m.home_team.last5.results}, ${m.away} ${m.away_team.last5.results}. No AI summary available.`), m.ai.tactical?.matchup && h('p', {}, h('b', {}, 'Tactics. '), m.ai.tactical.matchup), m.ai.final?.main_risks?.length ? h('p', {}, h('b', {}, 'Main risks. '), m.ai.final.main_risks.join(' ')) : null, h('p', {}, h('a', { href: `#match-${m.uid}` }, 'Read the full match report')));
  const head = ['Selection', 'Odds', 'Win chance', 'Value', 'Confidence'], num = [1, 2, 3];
  const secs = [
    sec('A', 'Executive summary', h('ul', {}, h('li', {}, `Target date: ${long(r.date)}, ${r.timezone}`), h('li', {}, `Last updated: ${stamp(r.updatedAt)}`), h('li', {}, `Competitions investigated: ${S.competitions}, of which ${S.matched} are in the live data`), h('li', {}, `Matches found: ${S.fixtures}. Analysed: ${S.analysed}. With usable odds: ${S.priced}`), h('li', {}, `AI companies used: ${S.aiProviders.join(', ') || 'none'}`), S.unavailable.length ? h('li', {}, `Unavailable: ${S.unavailable.join(', ')}`) : null), h('h4', {}, 'Limitations'), bullets(r.limitations)),
    sec('B', 'Competition coverage', table('', ['Competition', 'Matches', 'Research status', 'Notes'], r.coverage.map(c => [`${c.n}. ${c.competition}`, c.fixtures, c.status[0] + c.status.slice(1).toLowerCase(), c.notes || '']), [1])),
    sec('C', 'Complete fixture list', ms.length ? table('', ['ID', 'Competition', 'Home', 'Away', 'Kickoff NPT', 'Status'], ms.map(m => [m.uid, m.competition, m.home, m.away, time(m.kickoff), m.status])) : h('p', {}, 'No matches in these competitions on this date.')),
    sec('D', 'Individual match analysis', h('div', { class: 'filters' }, h('label', {}, 'Find a team', h('input', { id: 'q', type: 'search', oninput: filter })), h('label', {}, 'Competition', h('select', { id: 'comp', onchange: filter }, h('option', { value: '' }, 'All competitions'), [...new Set(ms.map(m => m.competition))].map(c => h('option', {}, c))))), list),
    sec('E', 'Statistical comparison', table('Averages per match, last 10. Home team first', ['Match', 'Goals for', 'Goals against', 'xG', 'xGA', 'Shots on target', 'Corners'], ok.map(m => { const p = f => `${f(m.home_team) ?? '?'} / ${f(m.away_team) ?? '?'}`; return col(`${m.home} v ${m.away}`, [p(t => t.last10.avgFor), p(t => t.last10.avgAgainst), p(t => st(t, 'xg')), p(t => st(t, 'xgA')), p(t => st(t, 'sot')), p(t => st(t, 'corners'))]); }), [1, 2, 3, 4, 5, 6]), h('p', { class: 'meta' }, '? means unavailable.')),
    sec('F', 'Tactical comparison', ok.some(m => m.ai.tactical?.matchup) ? h('ul', {}, ok.filter(m => m.ai.tactical?.matchup).map(m => h('li', {}, h('b', {}, `${m.home} v ${m.away}. `), m.ai.tactical.matchup))) : h('p', {}, 'The tactics agent did not run.')),
    sec('G', 'Final top four', singles.length ? table('', head, singles.map(slipLine), num) : h('p', {}, r.slips.singlesNote), r.slips.singlesNote && singles.length ? h('p', {}, r.slips.singlesNote) : null, singles.length && singles.length < 4 ? h('p', {}, `Only ${singles.length} met the standard. The list is not padded.`) : null, picks.filter(m => singles.some(s => s.legs[0].uid === m.uid)).map(pickNotes)),
    sec('H', 'Top two-match comparison', double ? [table('', head, double.legs.map(l => [`${l.label} (${l.match})`, l.odds.toFixed(2), pct(l.pWin), signed(l.ev * 100) + '%', l.confidence.toLowerCase()]), num), h('p', {}, `Together: odds ${double.odds.toFixed(2)}, ${pct(double.pWin)} chance that both win, so about ${pct(1 - double.pWin)} of the time this does not come in. The two matches are ${double.legs[0].competition === double.legs[1].competition ? 'in the same competition, so table effects could link them slightly' : 'in different competitions, with no known link'}. The calculation treats them as independent.`), picks.filter(m => double.legs.some(l => l.uid === m.uid)).map(pickNotes)] : h('p', {}, r.slips.doubleNote)),
    sec('I', 'Multi-match comparison', acca ? [table('', head, acca.legs.map(l => [`${l.label} (${l.match})`, l.odds.toFixed(2), pct(l.pWin), signed(l.ev * 100) + '%', l.confidence.toLowerCase()]), num), h('p', {}, `Together: odds ${acca.odds.toFixed(2)}, ${pct(acca.pWin)} chance that all ${acca.legs.length} win.`), picks.filter(m => acca.legs.some(l => l.uid === m.uid)).map(pickNotes)] : h('p', {}, r.slips.accaNote)),
    sec('J', 'Confidence ranking', ranked.length ? table('', head, ranked.map(slipLine), num) : h('p', {}, 'No selections to rank.'), h('p', {}, 'Confidence combines the number of bookmakers and how closely they agree, how far our model is from the market, the amount of form data, and the AI review. High needs a completed five-agent review.')),
    sec('K', 'Adversarial review', h('p', {}, 'Weak points found by the reviewing agent in the matches used for today\'s slips.'), picks.map(m => { const d = m.ai.review; return h('div', {}, h('h4', {}, `${m.home} v ${m.away}`), d ? [['Weakest assumptions', d.weakest_assumptions], ['Contradictions', d.contradictions], ['Possible model errors', d.possible_model_errors], ['Missing information', d.missing_information], ['Unresolved', m.ai.final?.unresolved], ['Disagreements', [...(m.ai.final?.disagreements || []), ...m.ai.notes]]].filter(([, v]) => v?.length).map(([n, v]) => h('p', {}, h('b', {}, `${n}. `), v.join(' '))) : h('p', {}, 'Not reviewed by an AI agent.')); }), ms.some(m => m.ai.vetoes?.length) ? h('p', {}, `The review rejected ${ms.reduce((s, m) => s + (m.ai.vetoes?.length || 0), 0)} selections across all matches.`) : null),
    sec('L', 'Final quality control', table('', ['Check', 'Result', 'Detail'], r.quality.map(q => [q.check, q.ok ? 'Passed' : 'Not met', q.note || '']))),
  ];
  return h('div', { class: 'two' }, h('nav', { class: 'toc', 'aria-label': 'Report sections' }, secs.map(s => h('a', { href: `#${s.id}` }, s.name))), h('div', {}, secs.map(s => s.el)));
}

/* ---------- track record ---------- */
function chart(points) {
  const W = Math.min(1160, Math.max(300, $('#main').clientWidth - 80)), H = W < 600 ? 240 : 300, L = 56, R = 12, T = 12, B = 30, ys = [0, ...points.map(p => p.y)], raw = [Math.min(...ys), Math.max(...ys)];
  const span = raw[1] - raw[0] || 1, step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500].map(x => x * 10 ** Math.floor(Math.log10(span / 5))).find(x => span / x <= 5) || span, lo = Math.floor(raw[0] / step) * step, hi = Math.ceil(raw[1] / step) * step || step;
  const x = i => L + (W - L - R) * (points.length === 1 ? .5 : i / (points.length - 1)), y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const s = (t, a, txt) => { const e = document.createElementNS('http://www.w3.org/2000/svg', t); for (const k in a) e.setAttribute(k, a[k]); if (txt !== undefined) e.textContent = txt; return e; };
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Running profit at a stake of ${state.stake} per slip, now ${signed(points.at(-1).y, 2)}` });
  for (let v = lo; v <= hi + 1e-9; v += step) svg.append(s('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: Math.abs(v) < 1e-9 ? '#1f1517' : '#e6cdc5', 'stroke-width': 1 }), s('text', { x: L - 8, y: y(v) + 5, 'text-anchor': 'end', 'font-size': 15, fill: '#674b4f' }, money(+v.toFixed(2))));
  svg.append(s('path', { d: points.map((p, i) => `${i ? 'L' : 'M'}${x(i)} ${y(p.y)}`).join(''), fill: 'none', stroke: '#0a5b3c', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
  svg.append(s('text', { x: L, y: H - 6, 'font-size': 15, fill: '#674b4f' }, points[0].date), s('text', { x: W - R, y: H - 6, 'text-anchor': 'end', 'font-size': 15, fill: '#674b4f' }, points.at(-1).date));
  const dot = s('circle', { r: 5, fill: '#0a5b3c', stroke: '#fdf0eb', 'stroke-width': 2, cx: x(points.length - 1), cy: y(points.at(-1).y) }); svg.append(dot);
  const box = h('div', { class: 'chart' }, svg), tip = h('div', { class: 'tip', hidden: true }); box.append(tip);
  svg.addEventListener('pointermove', e => { const b = svg.getBoundingClientRect(), i = Math.max(0, Math.min(points.length - 1, Math.round(((e.clientX - b.left) / b.width * W - L) / (W - L - R) * (points.length - 1)))), p = points[i]; dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(p.y)); tip.hidden = false; tip.textContent = `${p.date}: ${signed(p.y, 2)}`; tip.style.left = `${Math.max(70, Math.min(b.width - 60, x(i) / W * b.width + 16))}px`; tip.style.top = `${y(p.y) / H * b.height + 10}px`; });
  svg.addEventListener('pointerleave', () => { tip.hidden = true; });
  return box;
}
function recordView() {
  const all = state.history.slips, done = all.filter(s => ['WON', 'LOST', 'VOID'].includes(s.status)), open = all.length - done.length;
  const sum = list => { const st = list.length, back = list.reduce((a, s) => a + s.back, 0); return { n: st, won: list.filter(s => s.status === 'WON').length, exp: list.reduce((a, s) => a + s.pWin, 0), profit: (back - st) * state.stake, roi: st ? (back - st) / st : 0 }; };
  const intro = h('div', { class: 'lead' }, h('div', {}, h('h2', {}, 'Track record'), h('p', {}, `Every slip is saved before kickoff and settled at the same stake of ${money(state.stake)}. Losing days stay on the record.`)));
  if (!done.length) return h('div', {}, intro, h('div', { class: 'empty' }, h('p', {}, `No settled slips yet${open ? `, ${open} waiting for results` : ''}. Results are filled in each time the engine runs.`), h('p', {}, 'Wait for at least 200 settled slips before judging whether this makes money. Short runs, good or bad, are mostly luck.')));
  const t = sum(done), byDate = [...new Set(done.map(s => s.date))].sort(); let run = 0;
  const pts = byDate.map(d => ({ date: d, y: run += done.filter(s => s.date === d).reduce((a, s) => a + (s.back - 1) * state.stake, 0) }));
  const rows = [['Singles', s => s.type === 'single'], ['Doubles', s => s.type === 'double'], ['ACCAs', s => s.type === 'acca'], ['Graded "value"', s => s.grade === 'VALUE'], ['Graded "no value"', s => s.grade !== 'VALUE']].map(([n, f]) => [n, sum(done.filter(f))]);
  return h('div', {}, intro,
    h('dl', { class: 'kpis' }, [['Profit or loss', signed(t.profit, 0)], ['Return on stakes', signed(t.roi * 100) + '%'], ['Slips won', `${t.won} of ${t.n}`], ['Wins predicted', t.exp.toFixed(0)]].map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b)))),
    t.n < 200 ? h('p', {}, `${t.n} settled slips is a small sample. Wait for at least 200 before judging whether this makes money.`) : null,
    h('h3', { style: 'margin-bottom:.6rem' }, 'Running profit or loss'), chart(pts),
    table('By slip type', ['', 'Settled', 'Won', 'Predicted wins', 'Profit or loss', 'Return'], rows.filter(([, x]) => x.n).map(([n, x]) => [n, x.n, x.won, x.exp.toFixed(1), signed(x.profit, 2), signed(x.roi * 100) + '%']), [1, 2, 3, 4, 5]),
    table('Latest slips', ['Date', 'Slip', 'Selections', 'Odds', 'Result', 'Profit or loss'], [...all].reverse().slice(0, 60).map(s => [s.date, s.type === 'acca' ? 'ACCA' : s.type[0].toUpperCase() + s.type.slice(1), s.legs.map(l => `${l.label} (${l.match}${l.score ? `, ${l.score}` : ''})`).join(' + '), s.odds.toFixed(2), { OPEN: 'Waiting', MANUAL: 'Check by hand' }[s.status] || s.status[0] + s.status.slice(1).toLowerCase(), s.back === null ? '' : signed((s.back - 1) * state.stake, 2)]), [3, 5]));
}
const howView = () => h('div', { class: 'prose' }, h('h2', {}, 'How it works'),
  h('h3', {}, 'What "value" means'), h('p', {}, 'If something happens 60% of the time, fair odds are 1.67. A bookmaker offering 1.75 is paying more than the risk deserves: that is value. At 1.55 the same bet loses money over time, even though it usually wins.'),
  h('h3', {}, 'How the engine finds it'), h('ol', {}, ['It checks all 36 competitions and lists every match on the chosen Nepal date.', 'It collects form, xG, shots, corners, injuries, tables, weather and prices from every bookmaker in the feed.', 'It removes each bookmaker\'s margin and takes the middle of the market as the starting probability. Sharp bookmakers count more.', 'A Dixon-Coles goal model gives a second opinion, blended in at up to 25%.', 'Five AI agents work on each match. One researches news, two judge statistics and tactics without seeing each other, one tries to break the case, and one concludes. They can move expected goals by at most 15% and can reject a bet.', 'It compares fair odds with the best price across match result, double chance, draw no bet, handicap, total goals, team goals, both teams to score, corners and shots.'].map(x => h('li', {}, x))),
  h('h3', {}, 'How the slips are chosen'), h('p', {}, 'Singles need at least a 50% win chance and 2% value. The double and the ACCA use only outcomes with at least a 60% win chance, one per match, all at the same bookmaker, with combined odds of 2 or more. The engine picks the combination most likely to win. Values above 12% are thrown out, because they are nearly always a wrong or outdated price.'),
  h('h3', {}, 'When there is no value'), h('p', {}, 'Some days nothing passes. The site then shows the closest options, marked "No value at this price" or, where the price looks good but the evidence is too thin or conflicting, "Failed the checks". Skipping those days is the better choice for long-term results.'),
  h('h3', {}, 'What it cannot do'), h('p', {}, 'No system can make a bet certain. Combined odds of 2 mean about a 50% chance at a fair price, so a double or ACCA at that level will lose about half the time. Prices also move after the report is built, so use the "only worth it at" figure as your limit.'),
  h('h3', {}, 'Free mode'), h('p', {}, 'With only free keys, the engine covers 27 competitions and three markets: full-time result, handicap and total goals. It has no injury, xG or corners feed, so the AI agents have less to work with and confidence is usually moderate at best.'));

/* ---------- running an analysis ---------- */
function repo() { const m = location.hostname.match(/^([\w-]+)\.github\.io$/); if (!m) return null; const p = location.pathname.split('/')[1]; return { owner: m[1], name: p && !p.includes('.') ? p : `${m[1]}.github.io` }; }
async function run() {
  if (!$('#dateform').reportValidity()) return;
  const date = $('#date').value;
  if (state.local) {
    const r = await fetch(`/api/run?date=${date}`, { method: 'POST' }); if (!r.ok) return notice((await r.json()).error, true);
    return watchLocal();
  }
  const g = repo();
  if (!g) return notice('This page is not running from GitHub Pages or the local app, so it cannot start an analysis. Run "npm start" on your computer and open the address it shows.', true);
  let token = null; try { token = sessionStorage.getItem('gh'); } catch { /* blocked */ }
  if (!token) {
    const d = $('#tokendlg'); $('#actionslink').href = `https://github.com/${g.owner}/${g.name}/actions/workflows/analyse.yml`; $('#token').value = '';
    d.showModal(); await new Promise(r => d.addEventListener('close', r, { once: true }));
    token = $('#token').value.trim(); $('#token').value = ''; if (d.returnValue !== 'ok' || !token) return;
  }
  const r = await fetch(`https://api.github.com/repos/${g.owner}/${g.name}/actions/workflows/analyse.yml/dispatches`, { method: 'POST', headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' }, body: JSON.stringify({ ref: 'main', inputs: { date } }) });
  if (!r.ok) { try { sessionStorage.removeItem('gh'); } catch { /* fine */ } return notice(`GitHub refused to start the analysis (${r.status}). Check that the token covers this repository with Actions set to read and write.`, true); }
  try { sessionStorage.setItem('gh', token); } catch { /* fine */ }
  const began = Date.now(); $('#run').disabled = true;
  notice('GitHub is analysing the matches. This can take from a few minutes to over an hour on a busy day. The page updates itself when it is ready.');
  const poll = setInterval(async () => {
    const x = await getJson(`${date}.json`).catch(() => null);
    if (x && Date.parse(x.startedAt) > began - 60000) { clearInterval(poll); $('#run').disabled = false; notice(''); state.date = date; $('#date').value = date; load(); }
    else if (Date.now() - began > 6 * 36e5) { clearInterval(poll); $('#run').disabled = false; notice('No result after six hours. Open the Actions tab on GitHub to see what went wrong.', true); }
  }, 20000);
}
async function watchLocal() {
  $('#run').disabled = true;
  for (;;) {
    const s = await fetch('/api/status').then(r => r.json()).catch(() => null);
    if (!s) { notice('The local app stopped responding. Start it again with "npm start".', true); break; }
    if (!s.running) { if (s.ok) { notice(''); state.date = s.date; $('#date').value = s.date; await load(); } else if (s.error) notice(`The analysis stopped: ${s.error}`, true); break; }
    notice(`${s.date}: ${s.message}`, false, s); await new Promise(r => setTimeout(r, 1500));
  }
  $('#run').disabled = false;
}

/* ---------- page ---------- */
const demo = new URLSearchParams(location.search).has('demo');
function render() {
  const hash = location.hash.slice(1) || 'slips', view = /^(match-|sec-)/.test(hash) ? 'report' : ['slips', 'report', 'record', 'how'].includes(hash) ? hash : 'slips';
  document.querySelectorAll('.mast nav a').forEach(a => (a.hash === `#${view}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  const stay = view === 'report' && state.shown === 'report' && state.shownReport === state.report;
  if (!stay) $('#main').replaceChildren(state.loading ? h('p', {}, 'Loading') : { slips: slipsView, report: reportView, record: recordView, how: howView }[view]());
  const fresh = state.shown !== view; state.shown = view; state.shownReport = state.report;
  const target = document.getElementById(hash);
  if (target && hash !== 'main') { if (target.tagName === 'DETAILS') { target.hidden = false; target.open = true; } requestAnimationFrame(() => target.scrollIntoView({ behavior: 'instant' })); } else if (fresh) scrollTo(0, 0);
}
async function load() {
  state.loading = true; render();
  try { [state.report, state.history] = await Promise.all([getJson(demo ? 'demo.json' : `${state.date}.json`), demo ? { slips: [] } : getJson('history.json').then(x => x || { slips: [] })]); const i = await getJson('index.json'); state.dates = i?.dates || []; }
  catch (e) { notice(`${e.message}. Reload the page to try again.`, true); state.report = null; }
  state.loading = false; state.shownReport = null;
  if (demo && state.report) { state.date = state.report.date; $('#date').value = state.date; notice(h('span', {}, 'Example only. These teams, prices and AI comments are invented to show the layout. ', h('a', { href: './#slips' }, 'Leave the example'))); $('#run').disabled = true; }
  render();
}
function setDate(d) { if (!d) return; if (demo) { location.href = './'; return; } state.date = d; $('#date').value = d; load(); }
$('#date').addEventListener('change', e => setDate(e.target.value)); $('#prev').addEventListener('click', () => setDate(shift(state.date, -1))); $('#next').addEventListener('click', () => setDate(shift(state.date, 1)));
$('#run').addEventListener('click', () => run().catch(e => notice(`Could not start: ${e.message}`, true))); $('#dateform').addEventListener('submit', e => e.preventDefault());
addEventListener('hashchange', render);
state.date = today(); $('#date').value = state.date;
if (['localhost', '127.0.0.1'].includes(location.hostname)) { const s = await fetch('/api/status').then(r => (r.ok ? r.json() : null)).catch(() => null); state.local = !!s; if (s?.running) watchLocal(); }
load();
