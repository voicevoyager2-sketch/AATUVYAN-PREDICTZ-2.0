// Settles past slips at level stakes so the site shows a real record, good or bad.
import { config } from './config.mjs';
import { finished } from './free.mjs';
import { api } from './football.mjs';
import { settleGoals, settleCount } from './math.mjs';
import { COUNT_MARKETS } from './markets.mjs';

const COUNT_STAT = { CORNERS: 'Corner Kicks', CORNERSH: 'Corner Kicks', CORNERSA: 'Corner Kicks', SHOTS: 'Total Shots', SOT: 'Shots on Goal' };

/** -> 1 win, .5, 0 void/push, -.5, -1, null = not finished, 'MANUAL' = cannot be settled from the data */
export function legResult(leg, fx) {
  const st = fx?.fixture.status.short;
  if (['CANC', 'ABD', 'AWD', 'WO'].includes(st)) return 0;
  if (st === 'PST') return Date.now() - Date.parse(leg.kickoff) > 2 * 864e5 ? 0 : null;
  if (!['FT', 'AET', 'PEN'].includes(st)) return null;
  const { home, away } = fx.score.fulltime; // 90-minute score, as bookmakers settle
  if (!COUNT_MARKETS.includes(leg.market)) return home === null ? 'MANUAL' : settleGoals(leg, home, away);
  if (st !== 'FT') return 'MANUAL'; // totals would include extra time
  const get = id => { const v = fx.statistics?.find(s => s.team.id === id)?.statistics.find(s => s.type === COUNT_STAT[leg.market])?.value; return v === null || v === undefined ? null : +v; };
  const h = get(fx.teams.home.id), a = get(fx.teams.away.id);
  if (h === null || a === null) return 'MANUAL';
  return settleCount(leg, leg.market === 'CORNERSH' ? h : leg.market === 'CORNERSA' ? a : h + a);
}
export const factor = (r, odds) => (r > 0 ? 1 + r * (odds - 1) : 1 + r); // money back per 1 staked

export function settleSlip(slip, find) {
  let open = false, manual = false, back = 1;
  for (const l of slip.legs) {
    const r = l.result ?? legResult(l, find(l.fixtureId));
    if (r === null) { open = true; continue; }
    if (r === 'MANUAL') { l.result = 'MANUAL'; manual = true; continue; }
    l.result = r; const f = find(l.fixtureId); if (f) l.score = `${f.score.fulltime.home ?? '-'}-${f.score.fulltime.away ?? '-'}`;
    back *= factor(r, l.odds);
  }
  if (back === 0) return { ...slip, status: 'LOST', back: 0 };
  if (open) return slip;
  if (manual) return { ...slip, status: 'MANUAL', back: null };
  return { ...slip, status: back > 1 ? 'WON' : back === 1 ? 'VOID' : 'LOST', back: +back.toFixed(4) };
}

export async function settleHistory(history) {
  const legs = [...new Map(history.slips.filter(s => s.status === 'OPEN').flatMap(s => s.legs).filter(l => l.result === undefined && Date.parse(l.kickoff) < Date.now() - 125 * 60000).map(l => [l.fixtureId, l])).values()];
  const paid = config.footballKey ? legs.filter(l => !l.src) : [], ids = paid.map(l => l.fixtureId);
  const map = config.oddsKey ? await finished(legs.filter(l => l.src)) : new Map();
  for (let i = 0; i < ids.length; i += 20) for (const f of (await api('fixtures', { ids: ids.slice(i, i + 20).join('-') }, 10)).response) map.set(f.fixture.id, f);
  history.slips = history.slips.map(s => (s.status === 'OPEN' ? settleSlip(s, id => map.get(id)) : s));
  return { checked: legs.length, stillOpen: history.slips.filter(s => s.status === 'OPEN').length };
}

/** Record slips before kickoff only. A re-run may replace that day's slips until the first match starts. */
export function record(history, date, slips, now = Date.now()) {
  const flat = [...slips.singles.map(s => ({ type: 'single', ...s })), ...(slips.double ? [{ type: 'double', ...slips.double }] : []), ...(slips.acca ? [{ type: 'acca', ...slips.acca }] : [])]
    .map(s => ({ date, type: s.type, grade: s.grade, odds: s.odds, pWin: s.pWin, ev: s.ev, status: 'OPEN', back: null, recordedAt: new Date(now).toISOString(),
      legs: s.legs.map(({ fixtureId, src, match, competition, kickoff, market, side, line, label, book, odds, pWin }) => ({ fixtureId, ...(src && { src }), match, competition, kickoff, market, side, line, label, book, odds, pWin })) }));
  const old = history.slips.filter(s => s.date === date);
  const started = old.some(s => s.legs.some(l => Date.parse(l.kickoff) <= now));
  if (started || flat.some(s => s.legs.some(l => Date.parse(l.kickoff) <= now))) return false;
  history.slips = [...history.slips.filter(s => s.date !== date), ...flat];
  return true;
}
