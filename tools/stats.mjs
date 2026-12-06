// The owner's statistics page. Run `npm run stats`: it starts a small server that only this
// computer can reach, opens the page and fetches the numbers from the live game.
// The secret key is read from .secrets/online.env and sent in a request header by this
// script. It never reaches the browser, the address field or the browser history.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const env = Object.fromEntries(readFileSync(root + '.secrets/online.env', 'utf8').split('\n').map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]));
const SITE = process.env.STATS_SITE || 'https://shipit-pinball.pages.dev';
const PORT = Number(process.env.STATS_PORT || 5199);
if (!env.ADMIN_KEY) throw new Error('ADMIN_KEY is missing in .secrets/online.env');

http.createServer(async (req, res) => {
  // Only pages opened from this server may ask; another site open in the browser may not.
  const host = req.headers.host || '';
  if (host !== `127.0.0.1:${PORT}` && host !== `localhost:${PORT}`) return res.writeHead(403).end();
  if (req.url === '/data') {
    try {
      const r = await fetch(SITE + '/api/stats', { headers: { authorization: 'Bearer ' + env.ADMIN_KEY } });
      res.writeHead(r.status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(await r.text());
    } catch (e) {
      res.writeHead(502, { 'content-type': 'application/json' }).end(JSON.stringify({ error: String(e.message || e) }));
    }
    return;
  }
  if (req.url === '/') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(readFileSync(root + 'tools/stats.html', 'utf8').replaceAll('__SITE__', SITE));
  res.writeHead(404).end();
}).listen(PORT, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${PORT}/`;
  console.log(`Statistics for ${SITE} at ${url}  (Ctrl+C stops it)`);
  if (!process.env.STATS_NO_OPEN) execFile('open', [url], () => {});
});
