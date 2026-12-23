// Starts the installed Chrome and runs jobs side by side, one page each.
// Set CHROME=/path/to/chrome if it isn't found. BROWSER=webkit uses Safari's engine instead
// (once: npx playwright install webkit).
import { chromium, webkit } from 'playwright';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

export const cores = os.availableParallelism();
// Serves the page the way GitHub Pages does. Returns its address and a function to stop.
export const serve = () => new Promise(done => {
  const types = { html: 'text/html', js: 'text/javascript' }, s = http.createServer((q, r) => {
    const f = q.url.split('?')[0].slice(1) || 'index.html'; if (!/^[\w.-]+$/.test(f) || !fs.existsSync(new URL('../' + f, import.meta.url))) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'application/octet-stream' }); r.end(fs.readFileSync(new URL('../' + f, import.meta.url))); });
  s.listen(0, '127.0.0.1', () => done([`http://127.0.0.1:${s.address().port}/`, () => { s.closeAllConnections(); s.close(); }]));
});
export const script = (page, f) => page.addScriptTag({ path: fileURLToPath(new URL('../' + f, import.meta.url)) });
export async function parallel(jobs, work, { size = cores / 2, page: opts = {} } = {}) {
  size = Math.max(1, Math.min(12, Math.floor(size)));
  const browser = process.env.BROWSER === 'webkit' ? await webkit.launch() : await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : { channel: 'chrome' });
  const out = [], queue = jobs.map((j, i) => [j, i]);
  await Promise.all([...Array(Math.min(size, jobs.length))].map(async () => {
    for (let n; (n = queue.shift());) {
      const ctx = await browser.newContext(opts), page = await ctx.newPage();
      page.on('pageerror', e => { console.error('PAGE ERROR', e.stack || e.message); process.exitCode = 1; });
      out[n[1]] = await work(page, n[0]); await ctx.close();
    }
  }));
  await browser.close();
  return out;
}
