import { SHEET_ID, STREAM_CHANNEL } from '../../src/config.js';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, readdir, mkdir } from 'node:fs/promises';
import { resolve, extname, relative } from 'node:path';
import { chromium } from '@playwright/test';

const root = resolve('dist-preview');
const files = await readdir(root, { recursive: true, withFileTypes: true });
const html = await readFile(resolve(root, 'index.html'), 'utf8');
assert.match(html, /Datos y vídeo de prueba/);
const headers = await readFile(resolve(root, '_headers'), 'utf8');
assert.match(headers, /connect-src 'none'/);
assert.match(html, /http-equiv="Content-Security-Policy" content="[^"]+connect-src 'none'/);
assert.match(html, /src="\.\/assets\//);
const mount = '/PPstreams/';
const types = { '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.html':'text/html' };
for (const file of files) {
  if (file.isDirectory()) continue;
  assert.ok(types[extname(file.name)] || file.name === '_headers', 'Unexpected asset: ' + file.name);
  const bytes = await readFile(resolve(file.parentPath, file.name), 'utf8');
  const remote = /docs\.google|gstatic\.com|angelthump|discord\.com|themoviedb|\/api\/|\/spreadsheets\/|LIVE_MEDIA_KEY|__Host-pp/i;
  assert.ok(!remote.test(bytes) && !bytes.includes(SHEET_ID) && !bytes.includes(STREAM_CHANNEL),
    'Demo contains a production reference in ' + file.name);
}
const server = createServer(async (req,res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (!path.startsWith(mount)) throw Error('Outside mount');
    // Match a plain static host: no rewrites, SPA fallback or custom headers.
    const file = resolve(root, path.slice(mount.length) || 'index.html');
    if (relative(root, file).startsWith('..')) throw Error('Outside preview');
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)], 'Cache-Control':'no-store' }).end(data);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chromium', headless: true });
  await mkdir('test-results', { recursive: true });
  for (const width of [390, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers:'block' });
    const violations = [];
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin || !url.pathname.startsWith(mount) || url.pathname.includes('/api/')) {
        violations.push('nonlocal request');
        return route.abort();
      }
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => violations.push(e.name));
    page.on('console', message => { if (message.type() === 'error') violations.push('console error'); });
    const visit = async slug => {
      await page.locator('nav a[href="#/' + slug + '"]:visible').click();
      await page.waitForURL(origin + mount + '#/' + slug);
    };
    await page.goto(origin + mount);
    await page.waitForURL(origin + mount + '#/inicio');
    await page.getByRole('heading', { level: 1 }).waitFor();
    await page.screenshot({path:'test-results/demo-home-' + width + '.png'});
    await visit('pelis');
    const movie = page.locator('[data-card]').first();
    await movie.focus();
    await page.keyboard.press('Enter');
    const detail = page.getByRole('dialog');
    await detail.waitFor();
    assert.equal(await detail.locator('a,video').count(), 0);
    await page.keyboard.press('Escape');
    await detail.waitFor({state:'hidden'});
    await page.waitForFunction(() => document.activeElement?.hasAttribute('data-card'));
    await visit('series');
    await page.reload();
    const first = page.getByRole('button', { name:/La estación del norte/ });
    await first.waitFor();
    await page.screenshot({path:'test-results/demo-series-' + width + '.png'});
    await first.click();
    await detail.waitFor();
    assert.equal(await detail.locator('a,video').count(), 0);
    await page.keyboard.press('Escape');
    await detail.waitFor({state:'hidden'});
    await visit('directos');
    await page.reload();
    await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2);
    await page.getByRole('button',{name:'Simular reconexión'}).click();
    await page.getByRole('status').waitFor();
    await page.screenshot({path:'test-results/demo-live-' + width + '.png'});
    await page.getByRole('status').waitFor({state:'hidden'});
    assert.deepEqual(violations, []);
    console.log('Static /PPstreams/ demo: hash navigation, refresh, clean profile, no external requests at',width);
    await context.close();
  }
} finally {
  await browser?.close();
  server.close();
}
