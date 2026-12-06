// The starter table's wiring: physics, rules, picture, display, sound and controls, in one loop.
// The shared parts come from src/ (sim.js, dmd.js, audio.js); everything of this table is in this folder.
import RAPIER from '@dimforge/rapier2d-compat';
import { createSim, DT } from '../sim.js';
import { createDmd } from '../dmd.js';
import { createAudio } from '../audio.js';
import { STARTER_TABLE } from './table.js';
import { createRules } from './rules.js';
import { createView } from './view.js';

await RAPIER.init();
const table = STARTER_TABLE;
const sim = createSim(RAPIER, table);

const HS_KEY = 'starter.highscore';
let highScore = Number(localStorage.getItem(HS_KEY)) || 0;

const dmd = createDmd(document.getElementById('dmd-canvas'), {
  title: table.name,
  attract: () => [`HIGH SCORE ${highScore.toLocaleString('en-US')}`, 'PRESS SPACE TO START'],
});
// The sound engine plays the files in public/audio (manifest.json) and synthesizes anything missing.
// This table uses its effects but none of SHIP IT!'s music.
const audio = createAudio();
audio.play('music', 'none');

const rules = createRules(sim, {
  say: (main, sub = '', seconds = 2) => dmd.say(main, sub, seconds, 5),
  sfx: (name, value) => audio.play(name, value),
  gameOver(score) {
    if (score <= highScore) return false;
    highScore = score;
    localStorage.setItem(HS_KEY, String(score));
    return true;
  },
});
const S = rules.state;
const view = createView(table, sim, rules);

// ---------- controls ----------
const input = { left: false, right: false };
let charging = false;
let charge = 0;
const LEFT = new Set(['ShiftLeft', 'ArrowLeft', 'KeyZ']);
const RIGHT = new Set(['ShiftRight', 'ArrowRight', 'Slash', 'KeyM']);
const ACTION = new Set(['Space', 'Enter', 'ArrowDown']);

function actionDown() {
  audio.unlock();
  if (S.phase !== 'play') return rules.startGame();
  if (sim.ballOnPlunger()) charging = true;
}
function actionUp() {
  if (charging) sim.plunge(charge);
  charging = false;
  charge = 0;
}
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  audio.unlock();
  if (LEFT.has(e.code)) input.left = true;
  else if (RIGHT.has(e.code)) input.right = true;
  else if (ACTION.has(e.code)) actionDown();
  else if (e.code === 'ArrowUp' || e.code === 'KeyN') rules.nudge(Math.random() < 0.5 ? -1 : 1);
  else if (e.code === 'KeyS') audio.toggleMute();
  else return;
  e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  if (LEFT.has(e.code)) input.left = false;
  else if (RIGHT.has(e.code)) input.right = false;
  else if (ACTION.has(e.code)) actionUp();
});
window.addEventListener('blur', () => {
  input.left = input.right = false;
  actionUp();
});
// touch: the left and right halves of the screen are the flippers; a touch also starts and launches
const touches = new Map();
view.canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return actionDown();
  touches.set(e.pointerId, e.clientX < window.innerWidth / 2 ? 'left' : 'right');
  input.left = [...touches.values()].includes('left');
  input.right = [...touches.values()].includes('right');
  if (S.phase !== 'play' || sim.ballOnPlunger()) actionDown();
});
for (const type of ['pointerup', 'pointercancel']) {
  window.addEventListener(type, (e) => {
    touches.delete(e.pointerId);
    input.left = [...touches.values()].includes('left');
    input.right = [...touches.values()].includes('right');
    if (!touches.size) actionUp();
  });
}

// ---------- optional bot (?bot in the address) ----------
const bot = new URLSearchParams(location.search).has('bot');
function botPlay() {
  if (S.phase !== 'play') rules.startGame();
  if (sim.ballOnPlunger()) sim.plunge(Math.random());
  input.left = input.right = false;
  for (const b of sim.balls) {
    const p = b.body.translation();
    const v = b.body.linvel();
    if (p.y < 1.95 && p.y > 0.9 && v.y < 3) {
      if (p.x < 0.05 && p.x > -0.9) input.left = true;
      if (p.x > -0.05 && p.x < 0.9) input.right = true;
    }
  }
}

// ---------- loop ----------
// The physics runs in fixed steps of DT (1/480 s); the rules and the picture once per frame.
let acc = 0;
let last = performance.now();
function tick(dt) {
  acc += dt;
  while (acc >= DT) {
    if (bot) botPlay();
    sim.step(input);
    acc -= DT;
  }
  for (const ev of sim.takeEvents()) {
    rules.handle(ev);
    view.onEvent(ev);
  }
  rules.update(dt);
}
function frame(now) {
  const dt = Math.max(0, Math.min(1 / 30, (now - last) / 1000));
  last = now;
  tick(dt);
  if (charging) charge = Math.min(1, charge + dt / 1.35);
  dmd.update(dt, { phase: S.phase, score: S.score, ball: Math.min(S.ball, rules.BALLS), bonusX: S.bonusX, status: rules.status(), highScore });
  view.render(dt, charge);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// for automated checks
window.__pin = { sim, rules, input, view };
