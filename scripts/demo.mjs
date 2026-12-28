// Rebuilds docs/data/demo.json, the clearly labelled example page.
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mockFetch } from './mock.mjs';
const dir = await mkdtemp(join(tmpdir(), 'demo-'));
Object.assign(process.env, { DATA_DIR: dir, API_FOOTBALL_KEY: 'x', PERPLEXITY_API_KEY: 'x', GEMINI_API_KEY: 'x', OPENAI_API_KEY: 'x', ANTHROPIC_API_KEY: 'x', DEEPSEEK_API_KEY: 'x', API_CALLS_PER_MINUTE: '1000000' });
await rm(new URL('../.cache/', import.meta.url), { recursive: true, force: true });
const { today, addDays } = await import('../engine/config.mjs'), date = addDays(today(), 1);
globalThis.fetch = mockFetch({ date }).fetch;
const { analyse } = await import('../engine/run.mjs');
const r = await analyse(date);
r.demo = true; r.limitations.unshift('This is an example. All teams, prices, statistics and AI comments are invented.');
await writeFile(new URL('../docs/data/demo.json', import.meta.url), JSON.stringify(r));
await rm(new URL('../.cache/', import.meta.url), { recursive: true, force: true });
