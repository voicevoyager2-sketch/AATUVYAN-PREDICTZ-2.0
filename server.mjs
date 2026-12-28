// Private local version: npm start, then open http://localhost:4170
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, normalize } from 'node:path';
import { analyse } from './engine/run.mjs';
import { validDate } from './engine/config.mjs';

const PORT = +process.env.PORT || 4170, ROOT = new URL('./docs/', import.meta.url);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain' };
let job = { running: false };
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };

createServer(async (req, res) => {
  if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) return send(res, 403, { error: 'Local use only' });
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname === '/api/status') return send(res, 200, job);
  if (url.pathname === '/api/run' && req.method === 'POST') {
    // Other websites cannot start a run: browsers always send Origin on cross-site POSTs.
    if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return send(res, 403, { error: 'Blocked' });
    const date = url.searchParams.get('date') || '';
    if (!validDate(date)) return send(res, 400, { error: 'Choose a valid date.' });
    if (job.running) return send(res, 409, { error: `Already analysing ${job.date}.` });
    job = { running: true, date, message: 'Starting', done: 0, total: 0 };
    analyse(date, (message, p = {}) => { console.log(message); Object.assign(job, { message }, p); })
      .then(() => { job = { running: false, date, ok: true }; }, e => { console.error(e.message); job = { running: false, date, ok: false, error: e.message }; });
    return send(res, 202, job);
  }
  try {
    const path = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\]|\.\.)+/, '') || 'index.html';
    const file = new URL(path.replace(/\\/g, '/'), ROOT);
    if (!file.href.startsWith(ROOT.href)) return send(res, 403, 'No', 'text/plain');
    send(res, 200, await readFile(file), TYPES[extname(path)] || 'application/octet-stream');
  } catch { send(res, 404, 'Not found', 'text/plain'); }
}).listen(PORT, '127.0.0.1', () => console.log(`Open http://localhost:${PORT}`));
