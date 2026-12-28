// Reads every market, removes margins, compares prices with fair odds. PART 9.
import { config } from './config.mjs';
import { scoreMatrix, goalWeights, countDist, countWeights, devig, fitMarket } from './math.mjs';

const NAMES = [
  [/^(match winner|1x2|fulltime result)$/i, '1X2'], [/^goals over\/under$/i, 'OU'], [/^both teams (to )?score$/i, 'BTTS'],
  [/^double chance$/i, 'DC'], [/^(draw no bet|home\/away)$/i, 'DNB'], [/^asian handicap$/i, 'AH'],
  [/^total - home$/i, 'TTH'], [/^total - away$/i, 'TTA'], [/^corners over under$/i, 'CORNERS'],
  [/^home corners over\/under$/i, 'CORNERSH'], [/^away corners over\/under$/i, 'CORNERSA'],
  [/^total shots$/i, 'SHOTS'], [/^total shot ?on ?goal$|^total shots on (goal|target)$/i, 'SOT'],
];
export const COUNT_MARKETS = ['CORNERS', 'CORNERSH', 'CORNERSA', 'SHOTS', 'SOT'];
const DISPERSION = { CORNERS: 1.25, CORNERSH: 1.35, CORNERSA: 1.35, SHOTS: 1.7, SOT: 1.3 };
const DC = { 'home/draw': '1X', 'draw/away': 'X2', 'home/away': '12', '1x': '1X', x2: 'X2', 12: '12' };

export const keyOf = s => [s.market, s.side, s.line].filter(x => x !== undefined && x !== null).join(':');

function parseValue(market, raw) {
  const v = String(raw).trim().toLowerCase();
  if (market === '1X2') return ['home', 'draw', 'away'].includes(v) ? { side: v } : null;
  if (market === 'DNB') return ['home', 'away'].includes(v) ? { side: v } : null;
  if (market === 'BTTS') return ['yes', 'no'].includes(v) ? { side: v } : null;
  if (market === 'DC') return DC[v] ? { side: DC[v] } : null;
  const m = v.match(/^(home|away|over|under)\s*([+-]?\d+(?:\.\d+)?)$/);
  return m && (market === 'AH') === ['home', 'away'].includes(m[1]) ? { side: m[1], line: +m[2] } : null;
}

/** -> [{ market, book, sels: [{market, side, line, odds}] }] where each group is one complete two/three-way market */
export function readGroups(bookmakers, ahFlip = true) {
  const groups = [];
  for (const b of bookmakers) for (const bet of b.bets) {
    const market = NAMES.find(([re]) => re.test(bet.name.trim()))?.[1];
    if (!market) continue;
    const by = new Map();
    for (const { value, odd } of bet.values) {
      const p = parseValue(market, value), odds = +odd;
      if (!p || !(odds > 1.001)) continue;
      let g = p.line ?? 0;
      if (market === 'AH') {
        // Providers print the away line either as its own handicap (+0.5) or as the home line (-0.5).
        if (p.side === 'away') { if (ahFlip) p.line = -p.line; g = -p.line; }
        g = g || 0; p.line = p.line || 0;
      }
      if (!by.has(g)) by.set(g, new Map());
      by.get(g).set(p.side, { market, ...p, odds });
    }
    const need = { '1X2': 3, DC: 3 }[market] || 2;
    for (const [g, m] of by) if (m.size === need) groups.push({ market, line: g, book: b.name, sels: [...m.values()] });
  }
  return groups;
}

const median = a => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

/** Consensus fair probability for each selection. Sharp books count three times. */
function consensus(groups) {
  const acc = new Map();
  for (const g of groups) {
    const over = g.sels.reduce((s, x) => s + 1 / x.odds, 0) / (g.market === 'DC' ? 2 : 1);
    if (over < 0.97 || over > 1.25) continue; // broken or uncompetitive market
    const q = devig(g.sels.map(s => s.odds), g.market === 'DC' ? 2 : 1);
    g.sels.forEach((s, i) => {
      const k = keyOf(s);
      if (!acc.has(k)) acc.set(k, { sel: { market: s.market, side: s.side, ...(s.line !== undefined && { line: s.line }) }, qs: [], books: new Set(), prices: [] });
      const e = acc.get(k);
      for (let n = /pinnacle|sbobet|betfair/i.test(g.book) ? 3 : 1; n; n--) e.qs.push(q[i]);
      e.books.add(g.book); e.prices.push({ book: g.book, odds: s.odds });
    });
  }
  return new Map([...acc].map(([k, e]) => [k, { sel: e.sel, q: median(e.qs), books: e.books.size, prices: e.prices, spread: Math.max(...e.qs) - Math.min(...e.qs) }]));
}

const effective = w => (w.W + w.L > 0 ? w.W / (w.W + w.L) : 0);

/** Read the market: consensus prices plus the expected goals they imply. Null if there is no usable 1X2 market. */
export function readMarket(bookmakers) {
  const plain = consensus(readGroups(bookmakers).filter(g => g.market !== 'AH'));
  if (!plain.has('1X2:home')) return null;
  const targets = [...plain.values()].filter(e => e.sel.market === '1X2' || (e.sel.market === 'OU' && e.sel.side === 'over' && [1.5, 2.5, 3.5].includes(e.sel.line)))
    .map(e => ({ sel: e.sel, q: e.q, w: e.sel.market === '1X2' ? 2 : 1 }));
  const goals = fitMarket(targets, config.rho);
  const m = scoreMatrix(goals.home, goals.away, config.rho);
  // Pick the handicap reading that agrees with the 1X2 and goals markets.
  const ah = [true, false].map(flip => {
    const groups = readGroups(bookmakers, flip).filter(g => g.market === 'AH'), c = consensus(groups);
    // Lines whose margin makes no sense under this reading were dropped by consensus(): count them as errors too,
    // otherwise a wrong reading could win on the one line (0) where both readings agree.
    const kept = [...c.values()], total = kept.reduce((s, e) => s + e.prices.length, 0), dropped = groups.length * 2 - total;
    const sum = kept.reduce((s, e) => s + e.prices.length * Math.abs(effective(goalWeights(e.sel, m)) - e.q), 0);
    return { c, err: groups.length ? (sum + dropped * 0.5) / (groups.length * 2) : Infinity };
  }).sort((a, b) => a.err - b.err)[0].c;
  return { cons: new Map([...plain, ...ah]), goals, matrix: m };
}

export function countMeans(home, away) {
  const s = (t, k) => (t.stats[k].n >= 5 ? t.stats[k].avg : null);
  const side = (a, b, k) => { const x = s(a, k), y = s(b, k + 'A'); return x === null || y === null ? null : (x + y) / 2; };
  const add = (a, b) => (a === null || b === null ? null : a + b);
  const ch = side(home, away, 'corners'), ca = side(away, home, 'corners');
  return { CORNERSH: ch, CORNERSA: ca, CORNERS: add(ch, ca), SHOTS: add(side(home, away, 'shots'), side(away, home, 'shots')), SOT: add(side(home, away, 'sot'), side(away, home, 'sot')) };
}

/** Best believable price: skip a lone outlier more than 10% above the next book. */
export function bestPrice(prices, only) {
  const s = prices.filter(p => !only?.length || only.includes(p.book.toLowerCase())).sort((a, b) => b.odds - a.odds);
  while (s.length > 1 && (s[0].odds - 1) > (s[1].odds - 1) * 1.1 + 0.02) s.shift();
  return s[0] || null;
}

/** Price every selection. goals = final model expected goals (or null when data is too thin). */
export function evaluate(market, goals, means, w) {
  const matrix = scoreMatrix((goals || market.goals).home, (goals || market.goals).away, config.rho);
  const dists = Object.fromEntries(COUNT_MARKETS.map(k => [k, means?.[k] ? countDist(means[k], DISPERSION[k]) : null]));
  const out = [];
  for (const [key, e] of market.cons) {
    const isCount = COUNT_MARKETS.includes(e.sel.market);
    const mw = isCount ? (dists[e.sel.market] ? countWeights(e.sel, dists[e.sel.market]) : null) : goalWeights(e.sel, matrix);
    // Sanity check: a goals market far from the 1X2/total-goals consensus is probably mislabelled.
    if (!isCount && Math.abs(effective(goalWeights(e.sel, market.matrix)) - e.q) > 0.1) continue;
    const qModel = mw ? effective(mw) : null;
    const weight = qModel === null || (!isCount && !goals) ? 0 : w;
    const q = (1 - weight) * e.q + weight * (qModel ?? 0);
    const base = mw || { W: e.q, L: 1 - e.q, pWin: e.q, pPush: 0 };
    const T = base.W + base.L;                       // stake that is not returned as a push
    const pWin = Math.min(1 - base.pPush, base.W > 0 ? base.pWin * (q * T) / base.W : 0);
    const price = bestPrice(e.prices, config.myBookmakers);
    if (!price) continue;
    const evAt = o => T * (q * o - 1);
    out.push({
      key, ...e.sel, q: r(q), qMarket: r(e.q), qModel: qModel === null || weight === 0 ? null : r(qModel), pWin: r(pWin), pPush: r(base.pPush), T,
      books: e.books, spread: r(e.spread), book: price.book, odds: price.odds, ev: r(evAt(price.odds)), fairOdds: r(1 / q, 2), minOdds: Math.ceil(100 / q + 1e-9) / 100,
      prices: e.prices.filter(p => p.odds <= price.odds),
    });
  }
  return out;
}
const r = (x, d = 4) => +x.toFixed(d);

export function label(s, home, away) {
  const line = s.line > 0 && s.market === 'AH' ? `+${s.line}` : `${s.line}`;
  const ou = `${s.side === 'over' ? 'Over' : 'Under'} ${s.line}`;
  switch (s.market) {
    case '1X2': return s.side === 'draw' ? 'Draw' : `${s.side === 'home' ? home : away} to win`;
    case 'DC': return s.side === '1X' ? `${home} or draw` : s.side === 'X2' ? `${away} or draw` : `${home} or ${away} (no draw)`;
    case 'DNB': return `${s.side === 'home' ? home : away}, draw no bet`;
    case 'BTTS': return s.side === 'yes' ? 'Both teams to score' : 'Both teams to score: no';
    case 'OU': return `${ou} goals`;
    case 'TTH': return `${home} ${ou.toLowerCase()} goals`;
    case 'TTA': return `${away} ${ou.toLowerCase()} goals`;
    case 'AH': return `${s.side === 'home' ? home : away} ${line} handicap`;
    case 'CORNERS': return `${ou} corners`;
    case 'CORNERSH': return `${home} ${ou.toLowerCase()} corners`;
    case 'CORNERSA': return `${away} ${ou.toLowerCase()} corners`;
    case 'SHOTS': return `${ou} total shots`;
    case 'SOT': return `${ou} shots on target`;
  }
}
export const MARKET_NAMES = { '1X2': 'Full-time result', DC: 'Double chance', DNB: 'Draw no bet', BTTS: 'Both teams to score', OU: 'Total goals', TTH: 'Home team goals', TTA: 'Away team goals', AH: 'Asian handicap', CORNERS: 'Total corners', CORNERSH: 'Home corners', CORNERSA: 'Away corners', SHOTS: 'Total shots', SOT: 'Shots on target' };
