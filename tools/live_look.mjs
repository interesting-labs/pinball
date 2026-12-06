// Opens a page of the game headless and saves a picture: node tools/live_look.mjs <url> <png>
import { chromium } from 'playwright';
const [url, out] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const errs = []; p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await p.goto(url); await p.waitForTimeout(6000);
await p.screenshot({ path: out });
console.log('errors:', errs.length, errs.slice(0, 3), 'board:', await p.evaluate(() => document.getElementById('board')?.innerText.replace(/\n/g, ' | ').slice(0, 160)));
await b.close();
