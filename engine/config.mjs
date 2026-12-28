const env = process.env;
const num = (k, d) => (env[k] !== undefined && env[k] !== '' && Number.isFinite(+env[k]) ? +env[k] : d);

export const config = {
  timezone: 'Asia/Kathmandu',
  footballKey: env.API_FOOTBALL_KEY || '',
  oddsKey: env.ODDS_API_KEY || '',
  resultsKey: env.FOOTBALL_DATA_KEY || '',
  free: !env.API_FOOTBALL_KEY && !!env.ODDS_API_KEY,   // free mode: see free.mjs
  freeCredits: num('FREE_CREDITS_PER_RUN', 0),          // 0 = share the month's credits evenly
  resultsGapMs: num('RESULTS_GAP_MS', 6500),
  callsPerMinute: num('API_CALLS_PER_MINUTE', 200),
  aiMaxFixtures: num('AI_MAX_FIXTURES', !env.API_FOOTBALL_KEY && env.ODDS_API_KEY ? 12 : 0),
  aiConcurrency: num('AI_CONCURRENCY', 3),
  myBookmakers: (env.MY_BOOKMAKERS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean),

  // Selection rules
  minEdge: num('MIN_EDGE', 0.02),        // smallest expected value that counts as "value"
  maxEdge: num('MAX_EDGE', 0.12),        // anything larger is treated as a stale or wrong price
  minBooks: num('MIN_BOOKS', 4),         // bookmakers needed before a consensus is trusted
  maxSingles: 4,
  singleMinOdds: num('SINGLE_MIN_ODDS', 1.4),
  singleMinProb: num('SINGLE_MIN_PROB', 0.5),
  legMinProb: num('LEG_MIN_PROB', 0.6),
  doubleMinOdds: num('DOUBLE_MIN_ODDS', 2),
  accaMinOdds: num('ACCA_MIN_ODDS', 2),
  accaMaxLegs: 4,

  // Model
  rho: -0.08,                            // Dixon-Coles low-score adjustment (assumed, not fitted)
  modelWeightLeague: num('MODEL_WEIGHT', 0.25), // our model vs the bookmaker consensus
  modelWeightCup: 0.08,
  maxAiAdjustment: 0.15,                 // AI can move expected goals by at most +/-15%
};

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone }).format(new Date());
export const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const validDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d + 'T00:00:00Z'))
  && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
export const nptTime = iso => new Intl.DateTimeFormat('en-GB', { timeZone: config.timezone, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
