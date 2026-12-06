// Takes screenshots of staged game scenes with a headless browser, so the
// look can be judged without a window. Output: review/shots/<scene>.png
// Usage: PLAYWRIGHT_BROWSERS_PATH=.browsers node tools/shots.mjs
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'review', 'shots');
mkdirSync(out, { recursive: true });

const server = await createServer({ root, logLevel: 'error', server: { port: 5190, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto('http://localhost:5190/');
await page.waitForFunction(() => window.__pin, null, { timeout: 20000 });

// Each scene stages the game through the test hook, lets it draw, then is captured.
const holdBall = `(x, y) => { const P = window.__pin; while (P.sim.balls.length) P.sim.removeBall(P.sim.balls[0]); const b = P.sim.spawnBall(x, y); b.body.setEnabled(false); return b; }`;
const scenes = [
  ['01_attract', `() => {}`, 2500],
  ['02_ball_start', `() => { window.__pin.game.startGame(); }`, 1500],
  ['03_lower_playfield', `() => { const P = window.__pin; (${holdBall})(-0.6, 2.6); const S = P.game.state; S.ballSave = 9; S.played.add('better'); S.sleepy = 60; S.locks = 1; S.apps = 14; S.users = 0; S.standups[0] = S.standups[4] = true; P.sim.setPost(true); S.post = 9999; }`, 1800],
  ['04_middle_shots', `() => { const P = window.__pin; (${holdBall})(0.1, 5.2); P.sim.setDrop(0, true); P.sim.setDrop(1, true); P.sim.setPost(false); P.game.state.post = 0; P.game.state.promptLit = true; P.game.state.mysteryLit = true; P.game.state.userLit = true; P.game.state.userLeft = P.game.state.userWindow = 11.9; }`, 1800],
  ['05_upper_playfield', `() => { const P = window.__pin; (${holdBall})(0.3, 9.2); P.game.state.lanes = [true, false, true, false]; P.view.onEvent({ type: 'bumper', id: 0 }, 1010); P.game.state.userLit = false; P.game.state.bedLit = true; P.view.onEvent({ type: 'hammock' }, 7500); }`, 400],
  ['06_jackpot_show', `() => { const P = window.__pin; (${holdBall})(0.2, 4.5); P.game.state.multiball = true; P.view.show('jackpot'); P.view.onEvent({ type: 'rampDone' }, 60000); }`, 350],
  ['07_mode_chaos', `() => { const P = window.__pin; (${holdBall})(-0.4, 6.0); const S = P.game.state; S.multiball = false; S.bedLit = false; S.mode = { id: 'accept', name: 'ACCEPT ALL', chaos: true, time: 25, left: 18, hits: 2, goal: 4, trap: 'orbitL' }; P.view.show('mode'); }`, 900],
  // round 4: YESBOT has the table (Prompt Box = "no, undo that"), and FIX IT has left the right orbit broken (dark)
  ['07b_yesbot_takes_over', `() => { const P = window.__pin; (${holdBall})(0.6, 5.4); const S = P.game.state; S.mode = null; S.multiball = false; S.overnight = 0; S.broken = ['orbitR']; P.game.startTakeover(); S.takeover.mult = 3; S.takeover.pot = 184000; }`, 1500],
  // round 5: a Friday is running (orbits lit), the apps are worth 56% and the last real developer offers to help at the left inlane
  ['07c_friday_app_value', `() => { const P = window.__pin; (${holdBall})(-0.9, 3.2); const S = P.game.state; S.takeover = null; S.broken = []; S.apps = 41; S.friday = true; S.saturation = { value: 0.56, idle: 27, low: true, text: '56%' }; S.help = { lit: true, left: 9, time: 14, used: true }; }`, 1500],
  ['08_multiball_wide', `() => { const P = window.__pin; const S = P.game.state; S.takeover = null; S.broken = []; S.friday = false; S.help.lit = false; S.mode = null; S.multiball = true; S.tokens = 62; S.ultra = { agents: 3, peak: 3, burn: 3.9, used: 38, jackpots: 1, bought: 0, warned: false }; S.reviews = 214; S.reviewsLabel = 'MOSTLY NEGATIVE (NOBODY HAS PLAYED IT)'; S.downloads = 37; (${holdBall})(-1.2, 3.4); for (const [x, y] of [[0.9, 6.9], [0.2, 9.0]]) { const b = P.sim.spawnBall(x, y); b.body.setEnabled(false); } }`, 2200],
  ['08b_launch_ramp', `() => { const P = window.__pin; const S = P.game.state; S.multiball = false; S.overnight = 12; S.clock = '03:10'; S.apps = 23; const b = (${holdBall})(0, 5); b.held = 'ramp'; b.rampId = 1; b.rampS = 0.45; const q = [-0.2, 9.5, 1.3]; Object.assign(b.pos, { x: q[0], y: q[1], z: q[2] }); }`, 900],
  ['09_game_over', `() => { const P = window.__pin; while (P.sim.balls.length) P.sim.removeBall(P.sim.balls[0]); const S = P.game.state; S.multiball = false; S.overnight = 0; S.ball = 3; S.ballSave = 0; S.extraBall = false; P.game.handle({ type: 'drain', x: 0 }); }`, 800],
];
for (const [name, stage, wait] of scenes) {
  await page.evaluate(`(${stage})()`);
  await page.waitForTimeout(wait);
  await page.screenshot({ path: join(out, `${name}.png`) });
  console.log('shot', name);
}
// a close-up of the display and of the table centre, for detail
await page.screenshot({ path: join(out, '10_display_closeup.png'), clip: { x: 370, y: 0, width: 700, height: 200 } });
const fps = await page.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; performance.now() - t0 < 2000 ? requestAnimationFrame(f) : res(Math.round(n / 2)); }; requestAnimationFrame(f); }));
console.log('fps (headless, indicative only)', fps);
// Pause: P stops the game (nothing moves, the display says so) and P goes on; a window that loses focus in the
// middle of a ball pauses by itself. The second page hides the automation flag, which otherwise switches auto-pause off.
{
  const p2 = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  p2.on('pageerror', (e) => errors.push(String(e)));
  await p2.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false }));
  await p2.goto('http://localhost:5190/');
  await p2.waitForFunction(() => window.__pin, null, { timeout: 20000 });
  await p2.evaluate(() => window.__pin.game.startGame({ quirk: 'none' }));
  await p2.waitForTimeout(400);
  const probe = () => p2.evaluate(() => ({ paused: window.__pin.paused, t: window.__pin.game.state.time, flag: window.__pin.game.state.paused, status: window.__pin.game.status() }));
  const fail = (text) => { errors.push(`PAUSE: ${text}`); };
  await p2.keyboard.press('KeyP');
  const a = await probe();
  await p2.waitForTimeout(700);
  const b = await probe();
  if (!a.paused || !a.flag || b.t !== a.t || !b.status.startsWith('PAUSED')) fail(`P did not stop the game (${JSON.stringify([a, b])})`);
  await p2.screenshot({ path: join(out, '11_paused.png') });
  await p2.keyboard.press('ArrowLeft'); // a flipper does not wake it
  if (!(await probe()).paused) fail('a flipper key ended the pause');
  await p2.keyboard.press('KeyP');
  await p2.waitForTimeout(500);
  const c = await probe();
  if (c.paused || c.flag || !(c.t > b.t) || c.t - b.t > 1.5) fail(`P did not go on cleanly (${JSON.stringify([b, c])})`);
  await p2.evaluate(() => window.dispatchEvent(new Event('blur')));
  const d = await probe();
  await p2.waitForTimeout(500);
  const e = await probe();
  if (!d.paused || e.t !== d.t) fail('losing focus during a ball did not pause');
  await p2.keyboard.press('Space');
  await p2.waitForTimeout(300);
  const f = await probe();
  if (f.paused || !(f.t > e.t)) fail('Space did not go on');
  // A flipper key that is still held when play goes on must still hold its flipper (pause, and looking away).
  const flip = () => p2.evaluate(() => ({ left: window.__pin.input.left, right: window.__pin.input.right, paused: window.__pin.paused, keys: window.__pin.keys.size }));
  await p2.keyboard.down('KeyZ');
  await p2.keyboard.down('Slash');
  const h1 = await flip();
  await p2.keyboard.press('KeyP');
  const h2 = await flip();
  await p2.keyboard.press('KeyP');
  const h3 = await flip();
  if (!h1.left || !h1.right || h2.left || h2.right || !h2.paused || !h3.left || !h3.right || h3.paused) fail(`held flippers were lost across a pause (${JSON.stringify([h1, h2, h3])})`);
  await p2.evaluate(() => window.dispatchEvent(new Event('blur')));
  const h4 = await flip();
  await p2.keyboard.down('KeyZ'); // the key is still down: the browser repeats it when the window is back
  await p2.keyboard.press('Space');
  await p2.waitForTimeout(100);
  const h5 = await flip();
  if (h4.left || !h4.paused || h4.keys !== 0 || !h5.left || h5.right || h5.paused) fail(`a held flipper did not come back after looking away (${JSON.stringify([h4, h5])})`);
  await p2.keyboard.up('KeyZ');
  await p2.keyboard.up('Slash');
  const h6 = await flip();
  if (h6.left || h6.right || h6.keys !== 0) fail(`letting go did not drop the flippers (${JSON.stringify(h6)})`);
  console.log(errors.some((x) => x.startsWith('PAUSE')) ? 'pause check FAILED' : 'pause check ok (P, flipper ignored, blur, Space, held flipper keys survive a pause and a blur)');
  await p2.close();
}
console.log(errors.length ? `PAGE ERRORS:\n${errors.join('\n')}` : 'no page errors');
await browser.close();
await server.close();
process.exit(errors.length ? 1 : 0);
