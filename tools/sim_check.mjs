// Headless checks of the table physics:
//   1. no tunnelling: fast balls thrown around while the flippers hammer must
//      never leave the table outline.
//   2. bot play: a simple flipper bot plays for a while; we count how often
//      every shot is hit, how balls are lost and whether a ball gets stuck.
import RAPIER from '@dimforge/rapier2d-compat';
import { createSim, TUNE, TABLE } from '../src/sim.js';

await RAPIER.init();

function rng(seed) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function tunnelTest(seed, postUp = false) {
  const rnd = rng(seed);
  const sim = createSim(RAPIER);
  sim.setPost(postUp);
  const input = { left: false, right: false };
  let escapes = 0;
  let throws = 0;
  let ball = null;
  for (let i = 0; i < 480 * 240; i++) {
    if (!sim.balls.length || i % 720 === 0) {
      while (sim.balls.length) sim.removeBall(sim.balls[0]);
      ball = sim.spawnBall(-0.1 + rnd() * 0.5, 4.2 + rnd() * 1.2);
      const a = rnd() * Math.PI * 2;
      const sp = 10 + rnd() * 55;
      ball.body.setLinvel({ x: Math.cos(a) * sp, y: Math.sin(a) * sp }, true);
      throws++;
    }
    if (i % 37 === 0) input.left = rnd() < 0.5;
    if (i % 41 === 0) input.right = rnd() < 0.5;
    sim.step(input);
    sim.ejectScoop();
    for (const e of sim.takeEvents()) {
      if (e.type === 'hammock' && i % 3 === 0) sim.catchInHammock(e.ball);
      if (e.type === 'magnet' && i % 5 === 0) sim.catchInMagnet(e.ball);
    }
    if (i % 240 === 0) sim.ejectHammock();
    if (sim.balls.length && !ball.held) {
      const p = ball.body.translation();
      if (p.x < TABLE.left - 0.02 || p.x > TABLE.laneRight + 0.02 || p.y > TABLE.top + 0.05) {
        escapes++;
        console.log('  ESCAPE at', p.x.toFixed(2), p.y.toFixed(2));
        sim.removeBall(ball);
      }
    }
  }
  return { throws, escapes };
}

// Flips when a ball is over a flipper and coming down; `late` shifts the timing
// at random so the shots spread over the table like a human's would.
// With `features` the AUTOSAVE post is up half of the time and the hammock catches every ball that hits it.
function botPlay(seed, seconds, features = false) {
  const rnd = rng(seed);
  const sim = createSim(RAPIER);
  const input = { left: false, right: false };
  const count = {};
  const stuck = [];
  let still = 0;
  let aim = rnd();
  let ballTime = 0;
  let ballsPlayed = 0;
  for (let i = 0; i < 480 * seconds; i++) {
    if (!sim.balls.length) {
      sim.spawnBall();
      ballsPlayed++;
    }
    if (sim.ballOnPlunger()) sim.plunge(rnd());
    input.left = input.right = false;
    for (const b of sim.balls) {
      if (b.held) continue;
      const p = b.body.translation();
      const v = b.body.linvel();
      const near = p.y < 1.95 && p.y > 0.9 && v.y < 3;
      const reach = 0.25 + aim * 0.7; // how far out on the flipper the ball is allowed before flipping
      if (near && p.x < 0.05 && p.x > -TUNE.flipperPivotX + (1 - reach)) input.left = true;
      if (near && p.x > -0.05 && p.x < TUNE.flipperPivotX - (1 - reach)) input.right = true;
      const nearUpper = p.y < TUNE.upperFlipperPivotY + 0.15 && p.y > TUNE.upperFlipperPivotY - 0.55 && p.x > TUNE.upperFlipperPivotX - TUNE.upperFlipperLength - 0.15 && v.y < 3;
      if (nearUpper) input.right = true;
      const speed = Math.hypot(v.x, v.y);
      still = speed < 0.05 && !b.inLane ? still + 1 : 0;
      if (still === 480 * 4) stuck.push([+p.x.toFixed(2), +p.y.toFixed(2)]);
      if (still > 480 * 5) {
        sim.nudge((rnd() - 0.5) * 3, 2);
        still = 0;
      }
    }
    if (i % 240 === 0) aim = rnd();
    if (features && i % (480 * 15) === 0) sim.setPost(!sim.state.postUp);
    if (features && i % 720 === 0) sim.ejectHammock();
    sim.step(input);
    ballTime++;
    for (const e of sim.takeEvents()) {
      if (e.type === 'hit' || e.type === 'flipUp' || e.type === 'flipDown') continue;
      const key = e.side ? `${e.type}:${e.side}` : e.bank ? `${e.type}:${e.bank}` : e.type.startsWith('ramp') ? `${e.type}:${TABLE.ramps[e.id].name}` : e.type;
      if (e.type === 'hammock' && features) sim.catchInHammock(e.ball);
      if (e.type === 'magnet' && features && i % 4 === 0) sim.catchInMagnet(e.ball);
      count[key] = (count[key] || 0) + (e.type === 'spin' ? e.count : 1);
      if (e.type === 'scoop') sim.ejectScoop();
      if (e.type === 'drop' && sim.drops.every((d) => d.down)) {
        sim.resetDrops();
        count.bankComplete = (count.bankComplete || 0) + 1;
      }
    }
  }
  return { secondsPerBall: +(seconds / ballsPlayed).toFixed(1), count, stuck };
}

const tunnel = [...[1, 2, 3].map((seed) => tunnelTest(seed)), tunnelTest(4, true)];
console.log('TUNNEL', JSON.stringify(tunnel));
const r = botPlay(7, 900);
console.log('BOT seconds per ball', r.secondsPerBall);
console.log('BOT events', JSON.stringify(r.count, null, 1));
console.log('BOT stuck', JSON.stringify(r.stuck));
const f = botPlay(11, 600, true);
console.log('BOT with post and hammock: seconds per ball', f.secondsPerBall, 'stuck', JSON.stringify(f.stuck));
const bad = tunnel.some((t) => t.escapes) || r.stuck.length || f.stuck.length;
console.log(bad ? 'PHYSICS FAILED' : 'PHYSICS OK');
process.exit(bad ? 1 : 0);
