// Records the real game frame by frame for the promo film, in a tall 1080x1920 window.
// The page's clock is driven from here: every frame is exactly 16 ms of game time, so the
// film is smooth however long a screenshot takes. Alongside the frames a log is written of
// what happened when (voice cues, big sounds, game state), to cut the film from.
//   node promo/record.mjs main  [maxSeconds]   a whole autopilot game
//   node promo/record.mjs intro [seconds]      the waiting machine, then Start and the launch
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const take = process.argv[2] || 'main';
const limit = Number(process.argv[3] || (take === 'main' ? 330 : 9));
const STEP = 16;
const dir = `promo/work/frames_${take}`;
mkdirSync(dir, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2 });
page.on('pageerror', (e) => console.log('PAGE ERROR', String(e)));
await page.clock.install({ time: new Date('2026-11-13T10:00:00') });
await page.goto(`http://localhost:5183/${take === 'main' ? '?bot' : ''}`);
await page.waitForFunction(() => window.__pin, null, { timeout: 20000 });
// from here on the page's time stands still except when this script moves it
await page.clock.pauseAt(new Date('2026-11-13T10:05:00'));
await page.evaluate(() => {
  const P = window.__pin;
  const L = (window.__log = { frame: 0, events: [], last: '' });
  const v = P.audio.voice.bind(P.audio), p = P.audio.play.bind(P.audio);
  P.audio.voice = (cue, pri) => { L.events.push([L.frame, 'vo', cue]); return v(cue, pri); };
  P.audio.play = (n, val) => { if (n !== 'hit') L.events.push([L.frame, 'sfx', n]); return p(n, val); };
  let seen = 0;
  window.__snap = () => {
    // what the pixel display began to show, and how long it needs to be read (kind 'dmd')
    const tr = P.dmd.trace;
    for (; seen < tr.length; seen++) if (tr[seen].kind === 'show') L.events.push([L.frame, 'dmd', { main: tr[seen].main, sub: tr[seen].sub, need: tr[seen].need }]);
    const S = P.game.state;
    const s = JSON.stringify({ phase: S.phase, ball: S.ball, mb: !!S.multiball, mode: S.mode?.id || null, take: !!S.takeover, balls: P.sim.balls.length, apps: S.apps, users: S.users, night: S.overnight > 0 });
    if (s !== L.last) { L.last = s; L.events.push([L.frame, 'state', JSON.parse(s)]); }
    return S.phase;
  };
});
// let textures and fonts settle before the first frame that counts
for (let i = 0; i < 40; i++) await page.clock.runFor(STEP);

const frames = Math.round((limit * 1000) / STEP);
let over = -1;
const t0 = Date.now();
for (let f = 0; f < frames; f++) {
  if (take === 'intro') {
    if (f === Math.round(3200 / STEP)) await page.evaluate(() => window.__pin.game.startGame());
    if (f === Math.round(5200 / STEP)) await page.keyboard.down('Space');
    if (f === Math.round(6000 / STEP)) await page.keyboard.up('Space');
  }
  await page.evaluate((n) => { window.__log.frame = n; }, f);
  await page.clock.runFor(STEP);
  const phase = await page.evaluate(() => window.__snap());
  await page.screenshot({ path: `${dir}/${String(f).padStart(6, '0')}.jpg`, quality: 92, type: 'jpeg' });
  if (take === 'main' && phase === 'over' && over < 0) over = f;
  if (over >= 0 && f > over + Math.round(8000 / STEP)) break;
  if (f % 500 === 0) console.log(`frame ${f}  ${((Date.now() - t0) / 1000).toFixed(0)} s  ${phase}`);
}
const log = await page.evaluate(() => window.__log);
writeFileSync(`promo/work/log_${take}.json`, JSON.stringify({ step: STEP, events: log.events }));
console.log('done', take, log.frame + 1, 'frames');
await browser.close();
