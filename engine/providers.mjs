// One small adapter per AI company. Keys come from environment variables only.
import { config } from './config.mjs';
const e = process.env;
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Free Gemini keys allow only a few requests a minute, so free mode spaces them out.
const geminiGap = 60000 / (+e.GEMINI_CALLS_PER_MINUTE || (config.free ? 8 : 300));
let nextGemini = 0;
const geminiSlot = async () => { const now = Date.now(), at = Math.max(now, nextGemini); nextGemini = at + geminiGap; if (at > now) await sleep(at - now); };
const json = async (url, headers, body) => {
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(240000) });
      const t = await r.text();
      if (r.ok) return JSON.parse(t);
      last = new Error(`HTTP ${r.status} ${t.slice(0, 200).replace(/\s+/g, ' ')}`);
      if (r.status !== 429 && r.status < 500) throw Object.assign(last, { fatal: true });
    } catch (x) { last = x; if (x.fatal) throw x; }
    await sleep(/HTTP 429/.test(last.message) ? 25000 : 4000 * 2 ** i);
  }
  throw last;
};
const chat = (url, key, model, system, user, extra = {}) => json(url, { authorization: `Bearer ${key}` }, { model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], ...extra })
  .then(r => ({ text: r.choices[0].message.content, tokens: r.usage?.total_tokens || 0, sources: (r.search_results || []).map(s => ({ title: s.title, url: s.url, date: s.date || null })).concat((r.citations || []).filter(u => typeof u === 'string').map(url => ({ title: url, url }))) }));

export const PROVIDERS = {
  perplexity: { name: 'Perplexity', key: 'PERPLEXITY_API_KEY', model: () => e.PERPLEXITY_MODEL || 'sonar-pro', search: true,
    call: (m, s, u) => chat('https://api.perplexity.ai/chat/completions', e.PERPLEXITY_API_KEY, m, s, u) },
  deepseek: { name: 'DeepSeek', key: 'DEEPSEEK_API_KEY', model: () => e.DEEPSEEK_MODEL || 'deepseek-v4-pro', search: false,
    call: (m, s, u) => chat('https://api.deepseek.com/chat/completions', e.DEEPSEEK_API_KEY, m, s, u, { response_format: { type: 'json_object' } }) },
  openai: { name: 'OpenAI GPT', key: 'OPENAI_API_KEY', model: () => e.OPENAI_MODEL || 'gpt-6.1-terra', search: true,
    call: async (m, s, u, web) => {
      const r = await json('https://api.openai.com/v1/responses', { authorization: `Bearer ${e.OPENAI_API_KEY}` }, { model: m, instructions: s, input: u, ...(web && { tools: [{ type: 'web_search' }] }) });
      const c = r.output.filter(o => o.type === 'message').flatMap(o => o.content);
      return { text: c.map(x => x.text || '').join(''), tokens: r.usage?.total_tokens || 0, sources: c.flatMap(x => x.annotations || []).filter(a => a.url).map(a => ({ title: a.title || a.url, url: a.url })) };
    } },
  gemini: { name: 'Google Gemini', key: 'GEMINI_API_KEY', model: web => (web && e.GEMINI_SEARCH_MODEL) || e.GEMINI_MODEL || (config.free ? (web ? 'gemini-2.5-flash' : 'gemini-3.5-flash-lite') : 'gemini-3.8-flash'), search: true,
    call: async (m, s, u, web) => {
      await geminiSlot();
      const r = await json(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, { 'x-goog-api-key': e.GEMINI_API_KEY },
        { systemInstruction: { parts: [{ text: s }] }, contents: [{ role: 'user', parts: [{ text: u }] }], ...(web && { tools: [{ google_search: {} }] }) });
      const c = r.candidates?.[0];
      return { text: (c?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join(''), tokens: r.usageMetadata?.totalTokenCount || 0, sources: (c?.groundingMetadata?.groundingChunks || []).filter(g => g.web).map(g => ({ title: g.web.title, url: g.web.uri })) };
    } },
  claude: { name: 'Anthropic Claude', key: 'ANTHROPIC_API_KEY', model: () => e.ANTHROPIC_MODEL || 'claude-opus-5-6', search: true,
    call: async (m, s, u, web) => {
      const headers = { 'x-api-key': e.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' };
      const messages = [{ role: 'user', content: u }];
      let tokens = 0, content = [];
      for (let i = 0; i < 4; i++) { // long searches can pause and need to be continued
        const r = await json('https://api.anthropic.com/v1/messages', headers, { model: m, max_tokens: 8000, system: s, messages, ...(web && { tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }] }) });
        tokens += (r.usage?.input_tokens || 0) + (r.usage?.output_tokens || 0); content.push(...r.content);
        if (r.stop_reason !== 'pause_turn') break;
        messages.push({ role: 'assistant', content: r.content });
      }
      return { text: content.filter(b => b.type === 'text').map(b => b.text).join(''), tokens,
        sources: content.filter(b => b.type === 'web_search_tool_result' && Array.isArray(b.content)).flatMap(b => b.content.map(x => ({ title: x.title, url: x.url, date: x.page_age || null }))) };
    } },
};
export const available = () => Object.keys(PROVIDERS).filter(k => e[PROVIDERS[k].key]);
