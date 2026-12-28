// npm run check: tests every key and model with one tiny request each.
import { config } from '../engine/config.mjs';
import { PROVIDERS, available } from '../engine/providers.mjs';
import { api } from '../engine/football.mjs';
import { testOdds, credits } from '../engine/free.mjs';
if (config.oddsKey) {
  try { await testOdds(); console.log(`The Odds API: OK, ${credits.remaining} credits left this month`); } catch (e) { console.log(`The Odds API: FAILED, ${e.message}`); process.exitCode = 1; }
  if (config.resultsKey) { const r = await fetch('https://api.football-data.org/v4/competitions/PL', { headers: { 'X-Auth-Token': config.resultsKey } }).catch(() => null); console.log(`football-data.org: ${r?.ok ? 'OK' : `FAILED${r ? `, HTTP ${r.status}` : ''}`}`); if (!r?.ok) process.exitCode = 1; } else console.log('football-data.org: no key set (form data will be missing)');
}
console.log(`Mode: ${config.free ? 'FREE' : config.footballKey ? 'FULL (API-Football)' : 'no football data key found'}`);
if (!config.free) try {
  const s = (await api('status', {}, 0)).response;
  console.log(`API-Football: OK, ${s.subscription.plan} plan, ${s.requests.current}/${s.requests.limit_day} requests used today`);
  if (/free/i.test(s.subscription.plan)) console.log('  The Free plan does not include every season. Current matches may be refused, and 100 requests cover only a few matches.');
} catch (e) { console.log(`API-Football: ${config.footballKey ? 'FAILED, ' + e.message : 'no key set'}`); process.exitCode = 1; }
for (const [id, p] of Object.entries(PROVIDERS)) {
  if (!available().includes(id)) { console.log(`${p.name}: no key set (skipped)`); continue; }
  try { await p.call(p.model(), 'Reply in JSON.', 'Return {"ok":true} as JSON.', false); console.log(`${p.name}: OK, using ${p.model()}`); }
  catch (e) { console.log(`${p.name}: FAILED with model ${p.model()}, ${e.message}`); process.exitCode = 1; }
  if (id === 'gemini' && config.free) {
    const m = p.model(true);
    try { await p.call(m, 'Reply in JSON.', 'Return {"ok":true} as JSON.', true); console.log(`Gemini web search: OK, using ${m}`); }
    catch (e) { console.log(`Gemini web search: not available with ${m}. Slips still work, but without team news. (${e.message.slice(0, 120)})`); }
  }
}
