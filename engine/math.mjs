// Goal models. PART 8 of the master prompt.
const N = 11; // score grid 0..10

export const poisson = (k, l) => { let p = Math.exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p; };

/** Dixon-Coles score matrix, m[home][away], normalised to 1. */
export function scoreMatrix(lh, la, rho = -0.08) {
  const m = [];
  let sum = 0;
  for (let i = 0; i < N; i++) {
    m.push([]);
    for (let j = 0; j < N; j++) {
      const t = i === 0 && j === 0 ? 1 - lh * la * rho : i === 0 && j === 1 ? 1 + lh * rho : i === 1 && j === 0 ? 1 + la * rho : i === 1 && j === 1 ? 1 - rho : 1;
      const p = Math.max(0, poisson(i, lh) * poisson(j, la) * t);
      m[i].push(p); sum += p;
    }
  }
  return m.map(r => r.map(p => p / sum));
}

export function overview(m) {
  const o = { home: 0, draw: 0, away: 0, over05: 0, over15: 0, over25: 0, over35: 0, btts: 0 };
  const scores = [];
  m.forEach((r, i) => r.forEach((p, j) => {
    o[i > j ? 'home' : i < j ? 'away' : 'draw'] += p;
    for (const [k, l] of [['over05', .5], ['over15', 1.5], ['over25', 2.5], ['over35', 3.5]]) if (i + j > l) o[k] += p;
    if (i && j) o.btts += p;
    scores.push([`${i}-${j}`, p]);
  }));
  o.topScores = scores.sort((a, b) => b[1] - a[1]).slice(0, 5).map(([s, p]) => ({ score: s, p: +p.toFixed(3) }));
  return o;
}

/** Negative binomial for counts such as corners and shots, which vary more than Poisson allows. */
export function countDist(mean, dispersion) {
  const max = Math.ceil(mean * 3 + 20), out = [];
  const r = mean / (dispersion - 1), q = 1 / dispersion;
  let p = Math.pow(q, r);
  for (let k = 0; k <= max; k++) { out.push(p); p *= ((k + r) / (k + 1)) * (1 - q); }
  const s = out.reduce((a, b) => a + b, 0);
  return out.map(x => x / s);
}

/** Result of one bet for a margin d: +1 win, .5 half win, 0 push, -.5 half loss, -1 loss. Handles quarter lines. */
export function lineResult(d) {
  const one = x => (x > 1e-9 ? 1 : x < -1e-9 ? -1 : 0);
  const quarter = Math.abs((Math.abs(d) * 4) % 2 - 1) < 1e-6;
  return quarter ? (one(d - 0.25) + one(d + 0.25)) / 2 : one(d);
}

/** Settle a selection on a final score. Used by both the model and the results tracker. */
export function settleGoals({ market, side, line }, h, a) {
  const b = x => (x ? 1 : -1);
  switch (market) {
    case '1X2': return b(side === 'home' ? h > a : side === 'away' ? a > h : h === a);
    case 'DC': return b(side === '1X' ? h >= a : side === 'X2' ? a >= h : h !== a);
    case 'DNB': return h === a ? 0 : b((side === 'home') === (h > a));
    case 'BTTS': return b((side === 'yes') === (h > 0 && a > 0));
    case 'OU': return lineResult(side === 'over' ? h + a - line : line - h - a);
    case 'TTH': return lineResult(side === 'over' ? h - line : line - h);
    case 'TTA': return lineResult(side === 'over' ? a - line : line - a);
    case 'AH': return lineResult(side === 'home' ? h - a + line : a - h + line);
    default: return null;
  }
}
export const settleCount = ({ side, line }, n) => lineResult(side === 'over' ? n - line : line - n);

/**
 * Collapse outcomes into W (win weight) and L (loss weight). Half wins count half.
 * Expected profit per unit at odds o is W*(o-1) - L, whatever the line type.
 */
export function weights(pairs) {
  const r = { W: 0, L: 0, pWin: 0, pPush: 0 };
  for (const [res, p] of pairs) {
    if (res > 0) { r.W += res * p; r.pWin += p; } else if (res < 0) r.L += -res * p; else r.pPush += p;
  }
  return r;
}
export const goalWeights = (sel, m) => weights(m.flatMap((r, i) => r.map((p, j) => [settleGoals(sel, i, j), p])));
export const countWeights = (sel, dist) => weights(dist.map((p, k) => [settleCount(sel, k), p]));

/** Remove the bookmaker margin (power method). target = 1, or 2 for double chance. */
export function devig(odds, target = 1) {
  const raw = odds.map(o => 1 / o);
  let lo = 0.2, hi = 5;
  for (let i = 0; i < 60; i++) {
    const k = (lo + hi) / 2, s = raw.reduce((t, p) => t + p ** k, 0);
    if (s > target) lo = k; else hi = k;
  }
  return raw.map(p => p ** ((lo + hi) / 2));
}

/** Find the expected goals that best explain the market's own prices. */
export function fitMarket(targets, rho) {
  const err = (lh, la) => {
    const m = scoreMatrix(lh, la, rho);
    return targets.reduce((s, t) => { const w = goalWeights(t.sel, m); return s + (t.w || 1) * (w.W / (w.W + w.L) - t.q) ** 2; }, 0);
  };
  let best = [1.4, 1.1], e = err(...best);
  for (let step = 0.4; step > 0.004; step /= 2) {
    let moved = true;
    while (moved) {
      moved = false;
      for (const [dh, da] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const c = [best[0] + dh * step, best[1] + da * step];
        if (c[0] < 0.1 || c[1] < 0.1 || c[0] > 6 || c[1] > 6) continue;
        const ce = err(...c);
        if (ce < e - 1e-12) { best = c; e = ce; moved = true; }
      }
    }
  }
  return { home: best[0], away: best[1], error: Math.sqrt(e / targets.length) };
}

/** Recent form with newer matches weighted more (half-life five matches). */
const weighted = (rows, f) => {
  let s = 0, w = 0;
  rows.forEach((r, i) => { const v = f(r); if (v === null || v === undefined) return; const k = 0.5 ** (i / 5); s += k * v; w += k; });
  return w ? s / w : null;
};
const perf = (rows, xg, g) => {
  const goals = weighted(rows, r => r[g]), x = rows.filter(r => r[xg] !== null).length >= 4 ? weighted(rows, r => r[xg]) : null;
  return x === null ? goals : 0.6 * x + 0.4 * goals; // xG predicts better than goals, but keep both
};

/** Expected goals from season strength at home/away, recent form and xG, shrunk toward average. */
export function modelGoals({ home, away, standing, league }) {
  const lg = league || { home: 1.5, away: 1.2 };
  const overall = (lg.home + lg.away) / 2;
  const n = Math.min(home.matches.length, away.matches.length);
  if (n < 3) return null;
  const rating = (rows, kind, seasonVal, seasonAvg) => {
    const recent = kind === 'att' ? perf(rows, 'xg', 'gf') : perf(rows, 'xgA', 'ga');
    const r = recent / overall;
    const s = seasonVal === null ? null : seasonVal / seasonAvg;
    const raw = s === null ? r : 0.5 * r + 0.5 * s;
    const k = rows.length / (rows.length + 5);
    return 1 + (raw - 1) * k;
  };
  const pg = (row, v, k) => (row && row[v]?.played >= 4 ? row[v].goals[k] / row[v].played : null);
  const sh = standing.home, sa = standing.away;
  const lh = lg.home * rating(home.matches, 'att', pg(sh, 'home', 'for'), lg.home) * rating(away.matches, 'def', pg(sa, 'away', 'against'), lg.home);
  const la = lg.away * rating(away.matches, 'att', pg(sa, 'away', 'for'), lg.away) * rating(home.matches, 'def', pg(sh, 'home', 'against'), lg.away);
  const cl = x => Math.min(4.5, Math.max(0.2, x));
  return { home: cl(lh), away: cl(la), leagueAverage: league ? 'VERIFIED' : 'ESTIMATED', sample: n };
}
