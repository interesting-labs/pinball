// Fast-forwards a bot game without drawing and prints when the interesting moments happen.
import { chromium } from 'playwright';
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 540, height: 960 } });
await page.goto('http://localhost:5183/');
await page.waitForFunction(() => window.__pin, null, { timeout: 20000 });
const log = await page.evaluate(() => {
  const P = window.__pin, out = [];
  let t = 0;
  const v = P.audio.voice.bind(P.audio), p = P.audio.play.bind(P.audio);
  P.audio.voice = (cue, pri) => { out.push([+t.toFixed(1), 'VO', cue]); return v(cue, pri); };
  const big = new Set(['multiball', 'modeStart', 'modeDone', 'modeFail', 'jackpot', 'superJackpot', 'user', 'drain', 'gameOver', 'extraBall', 'night', 'morning', 'start']);
  P.audio.play = (n, val) => { if (big.has(n)) out.push([+t.toFixed(1), 'SFX', n]); return p(n, val); };
  P.pause(true);
  P.game.startGame();
  for (let i = 0; i < 300 * 4 && P.game.state.phase !== 'over'; i++) { P.advance(0.25); t += 0.25; }
  return { out, S: { phase: P.game.state.phase, score: P.game.state.score, apps: P.game.state.apps, users: P.game.state.users, t } };
});
console.log(JSON.stringify(log.S));
console.log(log.out.map((e) => e.join(' ')).join('\n'));
await browser.close();
