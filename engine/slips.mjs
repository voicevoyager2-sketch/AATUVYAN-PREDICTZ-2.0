// Builds the singles, the double and the ACCA. PARTS 14-16.
import { config } from './config.mjs';
import { bestPrice } from './markets.mjs';

const RANK = { HIGH: 3, MODERATE: 2, LOW: 1, INSUFFICIENT: 0 };
const evAt = (s, o) => s.T * (s.q * o - 1);

export function confidence(sel, fx) {
  let c = sel.books >= 8 && sel.spread < 0.08 ? 3 : sel.books >= config.minBooks ? 2 : 1;
  if (sel.qModel === null) c = Math.min(c, 2);
  else if (Math.abs(sel.qModel - sel.qMarket) > 0.1) c = Math.min(c, 1);
  else if (Math.abs(sel.qModel - sel.qMarket) > 0.05) c = Math.min(c, 2);
  if (fx.sample < 6) c = Math.min(c, 2);
  if (fx.ai?.status !== 'COMPLETED') c = Math.min(c, 2);       // no AI review, no HIGH
  if (fx.ai?.final?.confidence in RANK) c = Math.min(c, Math.max(1, RANK[fx.ai.final.confidence]));
  if (fx.ai?.review?.confidence_penalty > 0) c = Math.max(1, c - fx.ai.review.confidence_penalty);
  return Object.keys(RANK).find(k => RANK[k] === c);
}

const isValue = (s, ev) => ev >= config.minEdge && ev <= config.maxEdge && s.books >= config.minBooks && RANK[s.confidence] >= 2 && !s.vetoed;

const leg = (s, price, ev) => ({
  fixtureId: s.fixtureId, src: s.src, uid: s.uid, match: s.match, competition: s.competition, kickoff: s.kickoff, key: s.key, market: s.market, side: s.side, line: s.line, label: s.label,
  book: price.book, odds: price.odds, pWin: s.pWin, pPush: s.pPush, ev: +ev.toFixed(4), fairOdds: s.fairOdds, minOdds: s.minOdds, books: s.books, qMarket: s.qMarket, qModel: s.qModel, confidence: s.confidence,
});

/** One selection per match, ranked by Kelly fraction: rewards edge AND a high chance of winning. */
export function singles(pool) {
  const rank = s => (s.ev / (s.odds - 1)) * (s.confidence === 'HIGH' ? 1.25 : 1);
  const pick = (list, score, room, used) => {
    const best = new Map();
    for (const s of list) if (!used.has(s.fixtureId) && (!best.has(s.fixtureId) || score(s) > score(best.get(s.fixtureId)))) best.set(s.fixtureId, s);
    return [...best.values()].sort((a, b) => score(b) - score(a)).slice(0, room);
  };
  const ok = pool.filter(s => s.odds >= config.singleMinOdds && s.pWin >= config.singleMinProb && !s.vetoed);
  const value = pick(ok.filter(s => isValue(s, s.ev)), rank, config.maxSingles, new Set());
  const used = new Set(value.map(s => s.fixtureId));
  // Only when nothing qualifies: the least bad prices, clearly graded as having no edge.
  const rest = value.length ? [] : pick(ok.filter(s => s.books >= 2 && s.ev <= config.maxEdge), s => s.ev + 0.05 * s.pWin, config.maxSingles, used);
  return [...value.map(s => ({ grade: 'VALUE', ...slip([leg(s, s, s.ev)]) })), ...rest.map(s => ({ grade: 'NO_EDGE', ...slip([leg(s, s, s.ev)]) }))];
}

function slip(legs) {
  const prod = f => legs.reduce((p, l) => p * f(l), 1);
  return { legs, odds: +prod(l => l.odds).toFixed(2), pWin: +prod(l => l.pWin).toFixed(4), ev: +(prod(l => 1 + l.ev) - 1).toFixed(4),
    confidence: legs.map(l => l.confidence).sort((a, b) => RANK[a] - RANK[b])[0] };
}

/** All legs must come from ONE bookmaker, because that is the only way a multiple can be placed. */
export function multiple(pool, size, maxSize, minOdds, avoid = new Set()) {
  const books = new Set(pool.flatMap(s => s.prices.map(p => p.book)));
  const mine = config.myBookmakers;
  let best = null;
  for (const grade of ['VALUE', 'NO_EDGE']) {
    for (const book of books) {
      if (mine.length && !mine.includes(book.toLowerCase())) continue;
      const priced = pool.filter(s => !s.vetoed).map(s => { const p = s.prices.find(x => x.book === book); return p && { s, p, ev: evAt(s, p.odds) }; })
        .filter(x => x && x.s.books >= 2 && x.ev <= config.maxEdge && x.p.odds >= 1.12 && x.s.pWin >= config.legMinProb && (grade === 'NO_EDGE' || isValue(x.s, x.ev)));
      const per = new Map();
      for (const x of priced.sort((a, b) => b.ev / (b.p.odds - 1) - a.ev / (a.p.odds - 1))) {
        const l = per.get(x.s.fixtureId) || per.set(x.s.fixtureId, []).get(x.s.fixtureId);
        if (l.length < 5) l.push(x);
      }
      // Strongest matches first; the cap keeps the search quick on a full Saturday.
      const groups = [...per.values()].slice(0, 16);
      const walk = (i, legs, odds, p, ret) => {
        if (legs.length >= size && odds >= minOdds - 1e-9) {
          // Highest chance of winning first, nudged toward value and away from repeated matches.
          const score = p * (1 + 2 * (ret - 1)) * 0.97 ** legs.filter(l => avoid.has(l.s.fixtureId)).length;
          if (!best || score > best.score) best = { score, legs, grade, book };
          return;
        }
        if (legs.length === maxSize) return;
        for (let g = i; g < groups.length; g++) for (const x of groups[g]) walk(g + 1, [...legs, x], odds * x.p.odds, p * x.s.pWin, ret * (1 + x.ev));
      };
      walk(0, [], 1, 1, 1);
    }
    if (best) break;
  }
  return best && { grade: best.grade, book: best.book, ...slip(best.legs.map(x => leg(x.s, x.p, x.ev))) };
}

export function buildSlips(pool) {
  const s = singles(pool);
  const d = multiple(pool, 2, 2, config.doubleMinOdds);
  const a = multiple(pool, 3, config.accaMaxLegs, config.accaMinOdds, new Set(d?.legs.map(l => l.fixtureId)));
  const matches = new Set(pool.map(x => x.fixtureId)).size;
  const why = n => (matches < n ? `Only ${matches} upcoming match${matches === 1 ? '' : 'es'} had usable odds; this slip needs ${n}.` : 'No combination of likely outcomes reached the minimum odds at a single bookmaker.');
  const seen = new Map();
  [...s.flatMap(x => x.legs), ...(d?.legs || []), ...(a?.legs || [])].forEach(l => seen.set(l.fixtureId, (seen.get(l.fixtureId) || 0) + 1));
  return {
    singles: s, singlesNote: s.length ? (s[0].grade === 'NO_EDGE' ? 'No single passed every check today. These are the closest, not recommendations. Skipping them is the better choice.' : null) : 'No upcoming match had a likely outcome at usable odds.',
    double: d, doubleNote: d ? null : why(2), acca: a, accaNote: a ? null : why(3),
    shared: [...seen].filter(([, n]) => n > 1).map(([id]) => id),
  };
}
export { bestPrice };
