// Plays the first seconds of a game the way a phone does: touch only, no keyboard, no mouse.
// For each phone size it taps to start, holds and lets go to launch, flips left, right and both at once,
// and goes on after a pause, reading the game state through window.__pin after every step.
// Screenshots: review/phone/<size>_<step>.png
// Usage: PLAYWRIGHT_BROWSERS_PATH=.browsers node tools/phone_check.mjs [360x649 411x748 ...]
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'review', 'phone');
mkdirSync(out, { recursive: true });
const sizes = process.argv.slice(2).length ? process.argv.slice(2) : ['360x649', '411x748', '427x822', '748x411'];

const server = await createServer({ root, logLevel: 'error', server: { port: 5192, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=user-gesture-required'] });
const failures = [];

for (const size of sizes) {
  const [w, h] = size.split('x').map(Number);
  const ctx = await browser.newContext({
    viewport: { width: w, height: h }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  });
  const page = await ctx.newPage();
  // hide the automation flag, which otherwise switches auto-pause off
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
  page.on('pageerror', (e) => failures.push(`${size}: page error ${e}`));
  await page.goto('http://localhost:5192/');
  await page.waitForFunction(() => window.__pin, null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const state = () => page.evaluate(() => {
    const P = window.__pin;
    const S = P.game.state;
    const b = P.sim.balls[0]?.body.translation();
    return {
      phase: S.phase, paused: P.paused, left: P.sim.flippers.left.pressed, right: P.sim.flippers.right.pressed, onPlunger: !!P.sim.ballOnPlunger(),
      ballY: b ? +b.y.toFixed(2) : null, inLane: !!P.sim.balls[0]?.inLane, hints: [...document.querySelectorAll('#touch > .on')].map((e) => e.id).join(' '),
      pr: P.view.canvas.width / innerWidth,
    };
  });
  const steps = [];
  const check = async (name, ok, shot = true) => {
    const s = await state();
    const pass = ok(s);
    steps.push(`${pass ? 'ok  ' : 'FAIL'} ${name.padEnd(22)} ${JSON.stringify(s)}`);
    if (!pass) failures.push(`${size}: ${name} ${JSON.stringify(s)}`);
    if (shot) await page.screenshot({ path: join(out, `${size}_${name.replace(/\W+/g, '_')}.png`) });
  };
  const L = [w * 0.2, h * 0.8];
  const R = [w * 0.8, h * 0.8];

  await check('1 attract', (s) => s.phase === 'attract' && s.hints === 't-start' && s.pr <= 1.5);
  await touch('touchStart', [[w / 2, h / 2]]);
  await touch('touchEnd', []);
  await page.waitForTimeout(1500);
  await check('2 tap to start', (s) => s.phase === 'play' && s.onPlunger && s.hints.includes('t-launch') && s.hints.includes('t-left'));
  await touch('touchStart', [R]);
  await page.waitForTimeout(700);
  await check('3 holding plunger', (s) => s.onPlunger && s.hints.includes('t-launch'));
  await touch('touchEnd', []);
  await page.waitForTimeout(1200);
  await check('4 let go: launched', (s) => !s.onPlunger && !s.inLane && !s.hints.includes('t-launch'));
  await touch('touchStart', [L]);
  await page.waitForTimeout(120);
  await check('5 left flipper', (s) => s.left && !s.right, false);
  await touch('touchEnd', []);
  await touch('touchStart', [R]);
  await page.waitForTimeout(120);
  await check('6 right flipper', (s) => s.right && !s.left, false);
  await touch('touchEnd', []);
  await touch('touchStart', [L]);
  await touch('touchStart', [L, R]); // hold the left one, then the right thumb comes down too
  await page.waitForTimeout(700);
  await check('7 both held', (s) => s.left && s.right);
  await touch('touchEnd', []);
  // Lifting one thumb while the other stays down: the browser's touch emulation can only lift all fingers at once,
  // so this one step sends the pointer events a phone sends (two touch pointers, the right one let go).
  await page.evaluate(([l, r]) => {
    const c = window.__pin.view.canvas;
    const ev = (type, id, [x, y]) => (type === 'pointerdown' ? c : window).dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 71, clientX: x, clientY: y, bubbles: true }));
    ev('pointerdown', 71, l);
    ev('pointerdown', 72, r);
    ev('pointerup', 72, r);
  }, [L, R]);
  await page.waitForTimeout(100);
  await check('8 left still held', (s) => s.left && !s.right, false);
  await page.evaluate(([l]) => window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 71, pointerType: 'touch', clientX: l[0], clientY: l[1], bubbles: true })), [L]);
  for (let i = 0; i < 3; i++) {
    for (const p of [L, R]) {
      await touch('touchStart', [p]);
      await page.waitForTimeout(60);
      await touch('touchEnd', []);
    }
  }
  await page.waitForTimeout(500);
  await check('9 hints gone', (s) => !s.left && !s.right && (s.onPlunger || s.hints === ''));
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(300);
  await check('10 paused', (s) => s.paused);
  await touch('touchStart', [[w / 2, h / 2]]);
  await touch('touchEnd', []);
  await page.waitForTimeout(300);
  await check('11 tap goes on', (s) => !s.paused, false);
  console.log(`== ${size}\n${steps.join('\n')}`);
  await ctx.close();
}
console.log(failures.length ? `PHONE CHECK FAILED\n${failures.join('\n')}` : 'PHONE CHECK OK');
await browser.close();
await server.close();
process.exit(failures.length ? 1 : 0);
