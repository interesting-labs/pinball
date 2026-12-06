// Headless checks of the starter table (src/starter), the same way sim_check.mjs checks SHIP IT!:
//   1. no tunnelling: fast balls thrown in every direction never leave the table outline
//   2. a bot plays whole games with the starter rules: no ball may get stuck, every part must be hit,
//      and every game must end.
// Usage: node tools/starter_check.mjs [games]
import RAPIER from '@dimforge/rapier2d-compat';
import { createSim, DT } from '../src/sim.js';
import { STARTER_TABLE as TABLE } from '../src/starter/table.js';
import { createRules } from '../src/starter/rules.js';

await RAPIER.init();
const games = +(process.argv[2] || 8);

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function tunnelTest(seed) {
  const rnd = rng(seed);
  const sim = createSim(RAPIER, TABLE);
  const input = { left: false, right: false };
  let escapes = 0;
  let ball = null;
  for (let i = 0; i < 480 * 120; i++) {
    if (!sim.balls.length || i % 720 === 0) {
      while (sim.balls.length) sim.removeBall(sim.balls[0]);
      ball = sim.spawnBall(-1.5 + rnd() * 3.5, 3.5 + rnd() * 6);
      const a = rnd() * Math.PI * 2;
      const sp = 10 + rnd() * 55;
      ball.body.setLinvel({ x: Math.cos(a) * sp, y: Math.sin(a) * sp }, true);
    }
    if (i % 37 === 0) input.left = rnd() < 0.5;
    if (i % 41 === 0) input.right = rnd() < 0.5;
    sim.step(input);
    sim.takeEvents();
    if (sim.balls.length) {
      const p = ball.body.translation();
      if (p.x < TABLE.left - 0.02 || p.x > TABLE.laneRight + 0.02 || p.y > TABLE.top + 0.05) {
        escapes++;
        console.log('  ESCAPE at', p.x.toFixed(2), p.y.toFixed(2));
        sim.removeBall(ball);
      }
    }
  }
  return escapes;
}

// One whole game played by a simple flipper bot, through the real rules.
function playGame(seed) {
  const rnd = rng(seed);
  const sim = createSim(RAPIER, TABLE);
  const said = [];
  const rules = createRules(sim, { say: (main) => said.push(main), sfx() {}, gameOver: () => false });
  const S = rules.state;
  const input = { left: false, right: false };
  const count = {};
  const stuck = [];
  let still = 0;
  let aim = rnd();
  let t = 0;
  rules.startGame();
  while (S.phase === 'play' && t < 60 * 30) {
    if (sim.ballOnPlunger() && !sim.ballOnPlunger().auto) sim.plunge(rnd());
    input.left = input.right = false;
    for (const b of sim.balls) {
      const p = b.body.translation();
      const v = b.body.linvel();
      const near = p.y < 1.95 && p.y > 0.9 && v.y < 3;
      const reach = 0.25 + aim * 0.7;
      if (near && p.x < 0.05 && p.x > -reach) input.left = true;
      if (near && p.x > -0.05 && p.x < reach) input.right = true;
      still = Math.hypot(v.x, v.y) < 0.05 && !b.inLane ? still + 1 : 0;
      if (still === 480 * 4) stuck.push([+p.x.toFixed(2), +p.y.toFixed(2)]);
      if (still > 480 * 5) {
        sim.nudge((rnd() - 0.5) * 3, 2);
        still = 0;
      }
    }
    if (Math.floor(t / DT) % 240 === 0) aim = rnd();
    sim.step(input);
    t += DT;
    for (const e of sim.takeEvents()) {
      if (e.type !== 'hit') count[e.type] = (count[e.type] || 0) + 1;
      rules.handle(e);
    }
    rules.update(DT);
  }
  return { ended: S.phase === 'over', seconds: Math.round(t), score: S.score, count, stuck, said };
}

const escapes = [1, 2, 3].map(tunnelTest).reduce((a, b) => a + b, 0);
console.log('TUNNEL escapes', escapes);
const results = [];
for (let g = 0; g < games; g++) results.push(playGame(100 + g));
const total = {};
for (const r of results) for (const [k, v] of Object.entries(r.count)) total[k] = (total[k] || 0) + v;
const stuck = results.flatMap((r) => r.stuck);
console.log('GAMES', results.map((r) => `${r.score.toLocaleString('en-US')} in ${r.seconds}s`).join(', '));
console.log('EVENTS', JSON.stringify(total));
console.log('STUCK', JSON.stringify(stuck));
const parts = ['bumper', 'sling', 'drop', 'lane', 'standup', 'inlane', 'outlane', 'drain'];
const missing = parts.filter((k) => !total[k]);
if (missing.length) console.log('NEVER HIT', missing.join(', '));
const bad = escapes || stuck.length || missing.length || results.some((r) => !r.ended);
console.log(bad ? 'STARTER FAILED' : 'STARTER OK');
process.exit(bad ? 1 : 0);
