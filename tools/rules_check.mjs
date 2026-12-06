// Drives the rules through the paths a simple bot never reaches (tilt, every
// mode, the mode menu, multiball with super jackpot, the wizard mode, Ask the
// AI, the overnight run, the first user, extra ball) and checks that nothing throws, nothing gets stuck and the
// jokes stay in step with the voice script. Prints one line per check and
// exits 1 when any of them fails. Usage: node tools/rules_check.mjs
import RAPIER from '@dimforge/rapier2d-compat';
import { readFileSync } from 'node:fs';
import { createSim, DT, TABLE } from '../src/sim.js';
import { createGame, MODES, LEVELS, LINES, RETIRED, MYSTERY, MORNING, MISREAD, SPEAKERS, QUIRKS, REWRITES, WIZARD_AT, NEWS, MODELS } from '../src/game.js';

await RAPIER.init();
let seed = 4242;
Math.random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const script = JSON.parse(readFileSync(new URL('../audio/script.json', import.meta.url), 'utf8'));

let failed = 0;
function check(name, ok, detail = '') {
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`);
}

const cuesUsed = new Set();
function make() {
  const sim = createSim(RAPIER);
  const log = { say: [], voice: [] };
  const game = createGame(sim, {
    say: (main, sub, seconds, pri, fx, who) => log.say.push([main, sub, who || '']),
    sfx: () => {},
    voice: (cue, pri, index) => (cuesUsed.add(cue), log.voice.push([cue, index]), true),
    voiceCount: (cue) => script.vo[cue]?.length || 0,
    show: () => {},
    gameOver: () => false,
  });
  const input = { left: false, right: false };
  // run physics and rules for a while; stops early when until() is true
  function run(seconds, until) {
    for (let i = 0; i < seconds * 480; i++) {
      if (sim.ballOnPlunger() && !sim.ballOnPlunger().auto) sim.plunge(0.95);
      sim.step(input);
      for (const ev of sim.takeEvents()) game.handle(ev);
      if (i % 8 === 0) game.update(DT * 8);
      if (until?.()) return true;
    }
    return !until;
  }
  // put the ball in play right under the Prompt Box, moving up into it
  function intoScoop() {
    run(20, () => sim.balls.some((x) => !x.held));
    const b = sim.balls.find((x) => !x.held);
    b.body.setTranslation({ x: TABLE.scoop.x, y: TABLE.scoop.y - 0.6 }, true);
    b.body.setLinvel({ x: 0, y: 7 }, true);
    return run(2, () => sim.balls.some((x) => x.held === 'scoop'));
  }
  const fire = (type, extra = {}) => game.handle({ type, ...extra });
  const said = (text) => log.say.some(([main, sub]) => `${main} ${sub}`.includes(text));
  // a line spoken by one of the other voices (the display dresses it with a name plate; the text has no tag)
  const saidBy = (who) => log.say.some((line) => line[2] === who);
  const free = () => run(20, () => sim.balls.some((b) => !b.held && !b.inLane));
  return { sim, game, S: game.state, log, input, run, intoScoop, fire, said, saidBy, free };
}
const scoopFree = (g) => !g.sim.balls.some((b) => b.held === 'scoop');

// ---- 1. tilt, then the ball finds the Prompt Box: it must come back out and the ball must end
{
  const g = make();
  g.game.startGame({ quirk: 'none' });
  g.run(0.2);
  // the ball is still in the plunger lane: there is nothing to nudge, so mashing the nudge keys must not tilt
  g.game.nudge(1); g.game.nudge(-1); g.game.nudge(1); g.game.nudge(1);
  check('nudging with the ball in the plunger lane is not a tilt and not a warning', !g.S.tilt && g.S.tiltWarn === 0 && !g.said('DO NOT SHAKE'));
  g.free();
  g.game.nudge(1); g.game.nudge(-1);
  check('the second nudge of a free ball is a warning', !g.S.tilt && g.said('DO NOT SHAKE THE COMPUTER'));
  g.game.nudge(1);
  check('tilt is reached after three nudges', g.S.tilt && g.said('YOU SHOOK THE LAPTOP'));
  check('tilted ball is caught by the Prompt Box', g.intoScoop());
  check('tilted ball is released again', g.run(4, () => scoopFree(g)));
  check('tilted ball drains and ball 2 starts', g.run(90, () => g.S.ball === 2 && g.S.phase === 'play'), `ball ${g.S.ball} phase ${g.S.phase}`);
}

// ---- 2. a ball that reaches the Prompt Box while the bonus is counted is not kept either
{
  const g = make();
  g.game.startGame({ quirk: 'none' });
  g.run(0.2);
  g.S.phase = 'bonus';
  g.intoScoop();
  check('Prompt Box releases outside normal play', g.run(4, () => scoopFree(g)));
}

// ---- 3. the Prompt Box (three vague prompts, the mode behind each is hidden) and every mode, played to the end
// Sends the prompt that hides mode `id`. The check cheats: it looks behind the prompts, which a player cannot.
function startMode(g, id, keepPlayed = false) {
  if (!keepPlayed) g.S.played.clear();
  // a multiball that the earlier shots of this check happened to start must not take the Prompt Box away
  g.S.multiball = g.S.superLit = false;
  g.S.promptLit = true;
  g.S.mysteryLit = false;
  g.S.retry = null; // a mode that just failed must not claim the Prompt Box for its second go
  if (!g.intoScoop()) return false;
  const ch = g.S.choosing;
  if (!ch) return false;
  const at = ch.options.indexOf(id);
  if (at >= 0) ch.options[at] = ch.options[ch.index];
  ch.options[ch.index] = id;
  g.input.left = true; // hold one flipper (this press moves the menu one back) ...
  g.run(0.1);
  g.input.right = true; // ... and add the other within a moment: the menu goes back to the shown prompt and sends it
  g.run(0.1);
  g.input.left = g.input.right = false;
  g.run(3, () => g.S.mode);
  return g.S.mode?.id === id;
}
const SHOT = {
  orbitL: ['orbit', { side: 'left' }], orbitR: ['orbit', { side: 'right' }], ramp: ['rampDone', { id: 0 }], center: ['rampDone', { id: 1 }], scoop: ['scoop', {}],
};
{
  // not touching anything is ACCEPT ALL: the first prompt goes, unread
  const a = make();
  a.game.startGame({ quirk: 'none' });
  a.run(0.2);
  a.S.ballSave = 9999;
  check('every ball starts with the Prompt Box lit', a.S.promptLit && a.game.lit().scoop === 'START MODE');
  a.intoScoop();
  const first = a.S.choosing?.options[0];
  const before = a.S.score;
  check('doing nothing at the Prompt Box accepts the first prompt unread', a.run(9, () => a.S.mode) && a.S.mode.id === first && a.said('YOU DID NOT READ IT. ACCEPTED.') && a.S.score > before && a.S.stats.unread === 1, a.S.mode?.id);
}
{
  const g = make();
  g.game.startGame({ quirk: 'none' });
  g.run(0.2);
  g.S.ballSave = 9999;
  g.S.promptLit = true;
  g.intoScoop();
  const ch = g.S.choosing;
  check('Prompt Box shows three vague prompts and hides the modes', ch?.prompts.length === 3 && ch.options.length === 3 && new Set(ch.options).size === 3
    && g.said(`> ${ch.prompts[0]}`) && !MODES.some((mo) => g.said(`> ${mo.name}`) || g.said(`${mo.name} COMPLETE`)) && !g.S.mode && MODES.length === 6);
  g.fire('flipUp', { side: 'right' });
  check('a flipper moves to the next prompt', g.S.choosing?.index === 1 && g.S.choosing.touched);
  const shown = ch.options[1];
  check('the shown prompt is sent by itself and the mode is revealed', g.run(9, () => g.S.mode) && g.S.mode.id === shown && g.said('HEARD:') && !g.said('YOU DID NOT READ IT'), g.S.mode?.id);
  check('the ball leaves the Prompt Box after the menu', g.run(6, () => scoopFree(g)));
  g.S.mode.left = 0.01;
  g.run(0.5, () => !g.S.mode);
  g.run(4, () => scoopFree(g));
  check('one mode played: the finale counts down', g.S.wizardLeft === WIZARD_AT - 1 && !g.game.wizardReady());

  check('a prompt starts FIX IT', startMode(g, 'fixit'));
  g.run(5, () => scoopFree(g));
  // FIX IT: every fix breaks another shot; a letter on the walls repairs it; everything repaired at the end pays double
  g.S.signupLit = false;
  g.S.userIn = 999;
  const fixLit = g.S.mode.lit;
  check('FIX IT lights one shot', g.game.lit()[fixLit]?.startsWith('FIX IT'));
  g.fire(...SHOT[fixLit]);
  const victim = g.S.broken[0];
  check('the AI says YOU ARE ABSOLUTELY RIGHT and the fix breaks another shot', g.S.mode.hits === 1 && g.said('YOU ARE ABSOLUTELY RIGHT!') && g.S.broken.length === 1
    && victim !== fixLit && victim !== g.S.mode.lit && g.said('IS BROKEN'), `${fixLit} ${victim}`);
  check('a broken shot is dark and the walls say REPAIR', !(victim in g.game.lit()) && g.game.lit().fix === 'REPAIR' && g.game.lit().yes === 'REPAIR');
  const fixApps = g.S.apps;
  const fixScore = g.S.score;
  g.fire(...SHOT[victim]);
  check('a broken shot pays nothing and ships nothing', g.S.apps === fixApps && g.S.score === fixScore && g.S.stats.brokenHits === 1 && g.said('IT PAYS NOTHING'));
  g.fire('standup', { id: 0, bank: 'fix' });
  check('a letter on the walls turns it off and on again', g.S.broken.length === 0 && g.said('TURNED IT OFF AND ON AGAIN') && g.S.stats.repairs === 1 && g.game.lit().fix === 'FIX IT');
  for (let i = 0; i < 3 && g.S.mode?.id === 'fixit'; i++) {
    g.fire(...SHOT[g.S.mode.lit]);
    while (g.S.broken.length) g.fire('standup', { id: 4, bank: 'yes' });
  }
  check('FIX IT with everything repaired pays double', !g.S.mode && g.said('FIX IT. NO, FIX IT PROPERLY. COMPLETE') && g.said('FIXED PROPERLY: DOUBLE PAY'));
  g.run(4, () => scoopFree(g));
  // ... or finish without repairing: normal pay, and what is broken stays broken after the mode
  check('a prompt starts FIX IT again', startMode(g, 'fixit'));
  g.run(5, () => scoopFree(g));
  g.S.signupLit = false;
  for (let i = 0; i < 3 && g.S.mode?.id === 'fixit'; i++) g.fire(...SHOT[g.S.mode.lit]);
  check('FIX IT finished in a hurry leaves shots broken', !g.S.mode && g.S.broken.length === 2 && g.said('STILL BROKEN') && !(g.S.broken[0] in g.game.lit()), g.S.broken.join(' '));
  g.fire('standup', { id: 4, bank: 'yes' });
  g.fire('standup', { id: 1, bank: 'fix' });
  check('letters repair them one at a time', g.S.broken.length === 0);
  g.run(4, () => scoopFree(g));

  // MAKE IT BETTER: no shot is "the" shot, and every hit makes the AI rewrite one rule of the table without saying which
  check('both flippers send the prompt: MAKE IT BETTER', startMode(g, 'better'));
  g.S.signupLit = false;
  const all4 = ['orbitL', 'ramp', 'center', 'orbitR'];
  const betterLit = g.game.lit();
  check('MAKE IT BETTER lights every ramp and orbit, two of them double', all4.every((k) => /BETTER/.test(betterLit[k])) && all4.filter((k) => betterLit[k] === 'BETTER X2').length === 2);
  g.fire(...SHOT.orbitR);
  check('the AI rewrites a rule and does not say which', g.S.mode.hits === 1 && g.S.rewrites.length === 1 && !g.S.rewrites[0].found && g.said('I DO NOT KNOW WHAT IT CHANGED BUT IT WORKS'));
  const GIVEAWAY = { inlane: [['inlane', { side: 'left' }], ['inlane', { side: 'right' }]], bumper: [['bumper', { id: 0 }]], spin: [['spin', { count: 2 }]], sling: [['sling', { side: 'left' }]],
    standup: [['standup', { id: 4, bank: 'yes' }]], lane: [['lane', { id: 0 }]] };
  const first = g.S.rewrites[0];
  const plain = { inlane: 4000, bumper: 1010, spin: 500, sling: 110, standup: 4000, lane: 3000 }[first.kind];
  const betterScore = g.S.score;
  for (const ev of GIVEAWAY[first.kind]) g.fire(...ev);
  check('the switch that was changed gives it away and pays more than before', first.found && g.said('SO THAT IS WHAT IT CHANGED') && g.S.score - betterScore > plain + 10000, `${first.id} +${g.S.score - betterScore}`);
  for (let i = 0; i < 3 && g.S.mode?.id === 'better'; i++) g.fire(...SHOT.orbitR);
  check('MAKE IT BETTER completes on four, with any shot', !g.S.mode && g.said('MAKE IT BETTER COMPLETE') && g.said('IT LOOKS THE SAME BUT BETTER'));
  check('the rewritten rules stay for the rest of the ball', g.S.rewrites.length === 4 && new Set(g.S.rewrites.map((x) => x.kind)).size === 4 && REWRITES.length >= 8);
  g.run(4, () => scoopFree(g));

  check('menu picks ACCEPT ALL', startMode(g, 'accept'));
  g.run(4, () => scoopFree(g));
  const trap = g.S.mode.trap;
  let score = g.S.score;
  g.fire('sling', { side: 'left' });
  check('every switch pays in ACCEPT ALL', g.S.score - score >= 3000);
  const safe = Object.keys(SHOT).find((k) => k !== trap && k !== 'scoop');
  const prevHits = g.S.mode.hits;
  g.fire(...SHOT[safe]);
  check('a safe big shot is accepted', g.S.mode?.hits === prevHits + 1 && g.log.say.some(([m]) => m === 'ACCEPTED'));
  g.fire(...SHOT[trap]);
  check('the trap shot deletes the database and ends the mode', !g.S.mode && g.said('DELETE THE DATABASE') && g.S.stats.databases === 1);
  g.run(4, () => scoopFree(g));
  startMode(g, 'accept');
  g.fire(...SHOT[g.S.mode.trap]);
  check('the second deleted database is a record', g.S.stats.databases === 2 && g.said('AGAIN? THAT IS A RECORD.'));
  g.run(4, () => scoopFree(g));

  check('menu picks WHO IS THIS JASON?', startMode(g, 'jason'));
  g.fire('spin', { id: 0, count: 9 });
  check('nine spins are not a word yet, and the headline counts them down', g.S.mode.hits === 0 && g.S.mode.spun === 9);
  g.fire('spin', { id: 0, count: 1 });
  check('ten spins read a word of the error', g.S.mode.hits === 1 && g.said('ERROR: '));
  g.fire('orbit', { side: 'left' });
  check('a full orbit is half a word', g.S.mode.hits === 1 && g.S.mode.spun === 5);
  g.fire('orbit', { side: 'right' });
  check('... and two of them are a whole one', g.S.mode.hits === 2);
  g.fire('spin', { id: 1, count: 10 }); g.fire('spin', { id: 1, count: 10 });
  check('WHO IS THIS JASON? completes on four words', !g.S.mode && g.said('WHO IS THIS JASON? COMPLETE'));
  check('every misreading is a different word', new Set(MISREAD.map((w) => w.word)).size === MISREAD.length && MISREAD.length >= 12);
  g.run(4, () => scoopFree(g));

  check('menu picks IT IS LIVE (ON MY LAPTOP)', startMode(g, 'localhost'));
  g.S.mode.left = 10;
  g.fire('orbit', { side: 'left' });
  check('an orbit plugs in the charger', g.S.mode.left === 15);
  g.fire('rampDone', { id: 0 }); g.fire('rampDone', { id: 1 }); g.fire('rampDone', { id: 0 });
  check('the laptop mode completes on three ramps', !g.S.mode && g.said('IT IS LIVE (ON MY LAPTOP) COMPLETE') && g.said('SENT MUM THE LINK'));
  g.run(4, () => scoopFree(g));
  // ... or by keeping the ball on the upper table: the laptop stays awake, and a bumper jiggles the mouse
  check('the laptop mode starts again', startMode(g, 'localhost'));
  g.run(5, () => scoopFree(g));
  {
    while (g.sim.balls.length > 1) g.sim.removeBall(g.sim.balls[1]);
    g.S.pendingBalls = 0;
    const b = g.sim.balls.find((x) => !x.held);
    g.S.mode.left = 30;
    g.S.mode.up = g.S.mode.upPaid = g.S.mode.hits = 0;
    b.body.setEnabled(false);
    b.body.setTranslation({ x: 0.1, y: 9.4 }, false);
    g.run(0.3);
    check('a ball on the upper table keeps the laptop awake', g.S.mode?.live && g.S.mode.up > 0.2, `${g.S.mode?.up}`);
    const up = g.S.mode.up;
    g.fire('bumper', { id: 0 });
    check('a bumper jiggles the mouse: one more second awake', g.S.mode.up >= up + 1);
    g.run(4.2, () => g.S.mode?.hits >= 1);
    check('four seconds awake share the link once', g.S.mode?.hits === 1 && g.said('THE LAPTOP STAYED AWAKE'));
    b.body.setTranslation({ x: 0, y: 4 }, false);
    g.run(0.3);
    check('down by the flippers the laptop dozes off', g.S.mode && !g.S.mode.live);
    b.body.setEnabled(true);
    b.body.setLinvel({ x: 0.5, y: 2 }, true);
    g.S.mode.hits = 0;
    g.S.mode.left = 0.01;
    g.run(0.5, () => !g.S.mode);
    g.S.retry = null;
  }
  g.run(4, () => scoopFree(g));

  check('a prompt starts OUT OF CREDITS', startMode(g, 'credits'));
  g.run(5, () => scoopFree(g));
  g.S.mode.left = 10;
  g.fire('bumper', { id: 0 });
  check('a bumper finds free credits', g.S.mode.left === 11.5, `${g.S.mode.left}`);
  g.fire('sling', { side: 'left' });
  check('... and so does a slingshot', g.S.mode.left === 12, `${g.S.mode.left}`);
  g.S.mode.left = 1;
  for (let i = 0; i < 40; i++) g.fire('sling', { side: 'right' });
  check('there are only so many free trials', g.S.mode.left < g.S.mode.time && g.S.mode.free === 15, `${g.S.mode.left} ${g.S.mode.free}`);
  g.S.ballSave = 0;
  g.S.multiball = g.S.superLit = false;
  const plan = g.S.plan;
  g.fire('scoop');
  check('the Prompt Box upgrades the plan: refill and ball save', g.S.mode.left === g.S.mode.time && g.S.ballSave >= 8 && g.said('UPGRADED TO ') && g.S.plan === plan + 1 && g.S.spent > 0);
  g.S.ballSave = 9999;
  g.fire('scoop'); g.fire('scoop');
  check('OUT OF CREDITS completes on the third upgrade', !g.S.mode && g.said('OUT OF CREDITS COMPLETE'));
  g.run(4, () => scoopFree(g));

  // the finale needs WIZARD_AT different modes, not all six
  g.S.multiball = false;
  g.S.played.clear();
  g.S.played.add('better');
  g.run(0.2);
  check(`the finale is not ready after ${WIZARD_AT - 2} mode`, !g.game.wizardReady());
  g.S.played.add('fixit');
  g.run(0.2);
  check('one mode to go: the status line counts down', g.S.wizardLeft === 1 && !g.game.wizardReady() && (g.S.promptLit || g.game.lit().bank === 'LIGHT PROMPT BOX'));
  check('the third mode comes from the Prompt Box and is a new one', startMode(g, 'jason', true) && g.S.played.size === WIZARD_AT);
  g.run(5, () => scoopFree(g));
  g.S.mode.left = 0.01;
  g.run(0.5, () => !g.S.mode);
  g.S.multiball = g.S.signupLit = g.S.userLit = false;
  g.S.overnight = 0;
  g.run(0.2);
  g.S.help.lit = false;
  g.S.tag.lit = false;
  g.S.tag.hidden = 0;
  g.S.retry = null;
  g.S.chain.left = 0;
  check(`the finale is ready after ${WIZARD_AT} modes`, g.game.wizardReady() && g.S.wizardLeft === 0 && g.game.status().includes('SOMETHING BIG') && WIZARD_AT < MODES.length, `${g.game.wizardReady()} ${g.S.wizardLeft} ${g.game.status()}`);
  g.intoScoop();
  check('YESBOT DELETED EVERYTHING starts from the Prompt Box', g.S.mode?.wizard && g.S.multiball && g.said('DELETED EVERYTHING'));
  score = g.S.score;
  g.fire('rampDone'); g.fire('scoop');
  check('wizard jackpots pay', g.S.score > score + 300000, `+${g.S.score - score}`);
  g.S.mode.left = 0.05;
  g.run(1);
  check('the finale completes and the modes reset', !g.S.mode && g.S.played.size === 0 && g.S.wizards === 1 && g.said('EVERYTHING IS BACK'));
  g.run(0.2);
  check('the next finale asks for one more mode', g.S.wizardAt === WIZARD_AT + 1 && g.S.wizardLeft === WIZARD_AT + 1);
}

// ---- 4. multiball: locks from ramp and orbits, growing jackpot, add-a-ball, super jackpot
{
  const g = make();
  g.game.startGame({ quirk: 'none' });
  g.run(0.2);
  g.S.ballSave = 9999;
  g.fire('orbit', { side: 'left' }); g.fire('orbit', { side: 'left' }); g.fire('orbit', { side: 'right' });
  check('three orbits start an agent', g.S.locks === 1);
  g.fire('rampDone', { id: 1 });
  check('the LAUNCH ramp does not lock, it posts a launch', g.S.locks === 1 && g.S.launches === 1);
  g.fire('rampDone'); g.fire('rampDone');
  check('third lock starts multiball', g.S.multiball && g.S.pendingBalls >= 1);
  const first = g.S.jackpot;
  g.fire('rampDone', { id: 1 });
  check('the jackpot grows by 20,000 (either ramp)', g.S.jackpot === first + 20000);
  const pending = g.S.pendingBalls;
  g.fire('orbit', { side: 'right' }); g.fire('orbit', { side: 'right' });
  check('an orbit adds one ball, once', g.S.pendingBalls === pending + 1 && !g.S.addBallLit);
  g.fire('rampDone'); g.fire('rampDone');
  check('three jackpots light the super jackpot', g.S.superLit && g.game.lit().scoop === 'SUPER JACKPOT');
  const score = g.S.score;
  g.fire('scoop');
  check('the Prompt Box pays the super jackpot', g.S.score - score >= g.S.jackpot * 3 && !g.S.superLit);
  check('six ramps light the extra ball', g.S.extraBall, `ramps ${g.S.ramps}`);
}

// ---- 5. Ask the AI: every award runs
{
  const g = make();
  g.game.startGame({ quirk: 'none' });
  g.run(0.2);
  g.S.ballSave = 9999;
  let ok = true;
  try {
    for (let i = 0; i < MYSTERY.length * 3; i++) {
      g.S.mysteryLit = true;
      g.S.promptLit = false;
      // nothing else may claim the Prompt Box: no multiball of an earlier award, no mode, no finale
      g.S.multiball = g.S.superLit = false;
      g.S.mode = null;
      g.S.played.clear();
      g.S.ballSave = 9999; // (leaving the shooter lane sets the ball save back to 12 seconds)
      g.fire('scoop');
      g.run(2.5);
    }
  } catch (e) {
    ok = false;
    console.log(e.stack);
  }
  check('every Ask the AI award runs', ok && MYSTERY.every((a) => g.said(a.text)), MYSTERY.filter((a) => !g.said(a.text)).map((a) => a.text).join(' | '));
  check('the secret key ends up on the website and stays there', g.S.gags.apiKeyLeaks >= 1 && g.S.leak.includes('VISIBLE ON THE WEBSITE'));
  check('Ask the AI can answer DONE! and do nothing', MYSTERY.some((a) => a.text === 'DONE!'));
}

// ---- 5b. the running joke: apps race up, users stay near zero
{
  const g = make();
  g.game.startGame({ quirk: 'none' });
  g.run(0.2);
  g.S.ballSave = 9999;
  check('a game starts as IDEA GUY with 0 apps and 0 users', g.S.apps === 0 && g.S.users === 0 && g.S.levelName === 'IDEA GUY');
  g.S.promptLit = false;
  g.fire('rampDone'); g.fire('orbit', { side: 'left' }); g.fire('scoop'); g.fire('rampDone', { id: 1 });
  check('ramps, orbits and the Prompt Box each ship an app', g.S.apps === 4 && g.S.users === 0, `apps ${g.S.apps}`);
  check('the display names the app and its users', g.said('IS LIVE') || g.said('APP 4'));
  g.S.chain.left = 0;
  check('the status line is the scoreboard', (g.S.time = 0, g.game.status().startsWith(`APPS SHIPPED ${g.S.apps}   USERS 0`)) || g.S.signupLit);
  const score = g.S.score;
  g.fire('user');
  check('the REAL USER target is empty most of the time', g.S.users === 0 && g.S.score - score < 20000);
  // park the ball: what follows is about the rules, and a ball that drains in the middle would scare the new user away
  g.free();
  g.sim.balls.forEach((b) => b.body.setEnabled(false));
  g.S.ballSave = 0; // with a ball parked, any other ball simply drains: no ball save, so nobody is scared off
  g.S.orbitsToLock = 999; // and no multiball out of the orbits fired below
  // somebody clicks the link; only the sign-up page (left orbit) turns them into a visitor
  const click = (h) => { for (let i = 0; i < 40 && !h.S.signupLit; i++) h.fire('orbit', { side: 'right' }); return h.S.signupLit; };
  const settle = (h, until) => h.run(12, until);
  check('enough apps make somebody click the link', click(g) && g.game.lit().orbitL === 'SIGN-UP PAGE' && !g.S.userLit, `apps ${g.S.apps}`);
  g.fire('user');
  check('nobody can sign up before they see the sign-up page', g.S.users === 0);
  g.fire('orbit', { side: 'left' });
  check('the left orbit is the sign-up page: a visitor is looking', g.S.userLit && !g.S.signupLit && g.game.lit().user === 'REAL USER');
  g.S.userLeft = 0.05;
  settle(g, () => !g.S.userLit);
  check('the visitor leaves if nobody catches them', !g.S.userLit && g.said('THE VISITOR LEFT'));
  click(g);
  g.fire('orbit', { side: 'left' });
  const before = g.S.score;
  g.fire('user');
  check('the first user is your mum and pays big', g.S.users === 1 && g.said('USER 1: IT IS YOUR MUM') && g.S.score - before >= 500000, `+${g.S.score - before}`);
  check('the users label says who', g.game.usersLabel() === 'USERS: 1 (YOUR MUM)', g.game.usersLabel());
  check('every user raises the score multiplier', g.S.mult === LEVELS[g.S.level].mult + 0.25, `${g.S.mult}`);
  check('a new user might come back: the target lights again', settle(g, () => g.S.userLit && g.S.userBack) && g.said('YOUR MUM IS ONLINE') && g.game.lit().user === 'KEEP THE USER');
  g.S.userLeft = 0.05;
  settle(g, () => !g.S.userBack);
  check('mum never leaves', g.S.users === 1 && g.said('MUM IS STILL HERE'));
  click(g);
  g.fire('orbit', { side: 'left' });
  g.fire('user');
  settle(g, () => g.S.userLit && g.S.userBack);
  const kept = g.S.score;
  g.fire('user');
  check('hitting the target again keeps the user: a returning user', g.S.users === 2 && g.S.stats.kept === 1 && g.said('YOU CAME BACK') && g.S.score - kept >= 250000 && !g.S.userLit);
  click(g);
  g.fire('orbit', { side: 'left' });
  g.fire('user');
  check('later users are mostly you', g.game.usersLabel() === 'USERS: 3 (2 OF THEM YOU)', g.game.usersLabel());
  settle(g, () => g.S.userLit && g.S.userBack);
  g.S.userLeft = 0.05;
  settle(g, () => !g.S.userBack);
  check('a user who is not kept leaves, and takes a refund along', g.S.users === 2 && g.S.stats.churned === 1 && g.said('YOU, ON YOUR PHONE LEFT') && g.S.revenue === '$0.03', `${g.S.users} ${g.S.revenue}`);
  check('apps outnumber users by far', g.S.apps > g.S.users * 8, `${g.S.apps} apps, ${g.S.users} users`);

  // the project manager asks where the users are
  const h = make();
  h.game.startGame({ quirk: 'none' });
  h.run(0.2);
  h.S.ballSave = 9999;
  for (let i = 0; i < 3; i++) h.fire('standup', { id: i, bank: 'fix' });
  check('F-I-X lights Ask the AI', h.S.mysteryLit && h.said('FIX IT'));
  for (let i = 0; i < 3; i++) h.fire('standup', { id: i, bank: 'fix' });
  check('the second FIX IT is NO, FIX IT PROPERLY and raises the AUTOSAVE post', h.said('NO, FIX IT PROPERLY') && h.S.post > 0 && h.sim.state.postUp);
  h.S.gags.yes = 1; // the first YES TO ALL of a game is the takeover (checked further down); this is the ordinary kind
  for (let i = 3; i < 6; i++) h.fire('standup', { id: i, bank: 'yes' });
  h.run(2);
  check('Y-E-S is YES TO ALL, unread', h.said('YES TO ALL') && h.said('YOU ACCEPTED:'));
  // the credits meter: bumpers burn it, and at zero the plan upgrades itself
  const plan = h.S.plan;
  h.S.ballSave = 0;
  for (let i = 0; i < 40 && h.S.plan === plan; i++) h.fire('bumper', { id: i % 3 });
  check('out of credits: the plan upgrades itself and sells a short ball save', h.S.plan === plan + 1 && h.S.planName === 'PRO' && h.said('PLAN UPGRADED') && h.S.ballSave >= 5 && h.S.credits === 100 && h.S.spent === 20);
  h.S.ballSave = 9999;
  // the undo that cannot undo
  h.run(20, () => h.sim.balls.some((x) => !x.held && !x.inLane));
  h.S.undo = true;
  h.fire('outlane', { side: 'left', ball: h.sim.balls.find((x) => !x.held && !x.inLane) });
  check('undo fails out loud and the ball comes back anyway', !h.S.undo && h.said('UNDOING...') && h.run(4, () => h.said('UNDO FAILED') && h.said('IT SAID SORRY, SO WE ARE GOOD')) && h.sim.balls.length >= 1);
  h.S.apps = 5;
  check('with zero users for a while the PM asks', h.run(120, () => h.said('WHERE ARE THE USERS?')) || h.S.users > 0);
}

// ---- 5c. bedtime: the spinners make you sleepy, the hammock takes the ball, the agents run unattended
{
  const g = make();
  g.game.startGame({ quirk: 'none' });
  g.run(0.2);
  g.S.ballSave = 9999;
  g.fire('hammock', { strength: 5 });
  check('the hammock is a toy when it is not bedtime', g.S.overnight === 0 && g.S.stats.naps === 1);
  g.fire('spin', { id: 1, count: 40 });
  check('spinning lights bedtime', g.S.bedLit && g.game.lit().hammock === 'GO TO BED' && g.said('BEDTIME'));
  g.run(20, () => g.sim.balls.some((x) => !x.held && !x.inLane));
  const ball = g.sim.balls.find((x) => !x.held);
  const apps = g.S.apps;
  g.fire('hammock', { strength: 5, ball });
  check('at bedtime the hammock takes the ball', ball.held === 'hammock' && g.S.overnight > 19 && g.said('GOOD NIGHT'));
  check('the hammock gives the ball back', g.run(4, () => !ball.held));
  let ok = true;
  const seen = new Set();
  try {
    for (let i = 0; i < MORNING.length * 2; i++) {
      g.S.overnight = Math.min(g.S.overnight, 6) || 6;
      g.S.ballSave = 9999;
      g.run(10, () => g.S.overnight === 0);
      seen.add(g.S.morning);
      g.run(3);
      g.S.multiball = false;
      g.S.bedLit = false;
      g.S.overnight = 6;
    }
  } catch (e) {
    ok = false;
    console.log(e.stack);
  }
  check('the agents ship apps by themselves overnight', g.S.apps > apps + 2 && g.said('ZZZ'), `apps ${apps} -> ${g.S.apps}`);
  check('every morning-after result runs', ok && g.said('THE MORNING AFTER') && seen.size === MORNING.length, `${seen.size}/${MORNING.length}`);
}

// ---- 6. rank, extra ball, bonus receipt, running gags, game over
{
  const g = make();
  g.game.startGame({ quirk: 'none' });
  g.run(0.2);
  for (let i = 0; i < 40; i++) g.fire('orbit', { side: i % 2 ? 'left' : 'right' });
  for (let t = 0; t < 90 && !(g.saidBy('ci') && g.saidBy('pm')); t++) {
    g.S.ballSave = 9999;
    g.run(1);
  }
  g.S.ballSave = 0;
  check('apps shipped raise the rank', g.S.level >= 2 && g.S.levelName.startsWith(LEVELS[g.S.level].name.split(' (')[0]), `${g.S.levelName} ${g.S.apps}`);
  const level = g.S.level;
  // lose three balls down the left outlane
  for (let ball = 1; ball <= 3; ball++) {
    g.run(30, () => g.S.phase === 'play' && g.sim.balls.length === 1 && !g.sim.balls[0].inLane);
    g.S.ballSave = 0;
    g.S.undo = false;
    g.S.multiball = false;
    g.S.pendingBalls = 0;
    g.S.overnight = 0;
    g.S.bedLit = false;
    while (g.sim.balls.length > 1) g.sim.removeBall(g.sim.balls[1]);
    const b = g.sim.balls[0];
    b.body.setTranslation({ x: -2.36, y: 2.2 }, true);
    b.body.setLinvel({ x: 0, y: -3 }, true);
    g.run(40, () => g.S.ball > ball || g.S.phase === 'over');
  }
  check('the game ends after three balls', g.S.phase === 'over' || g.S.phase === 'attract', g.S.phase);
  check('the rank is kept through the game', g.S.level >= level);
  check('the bonus is an itemised receipt', g.said('LINES OF CODE WRITTEN:') && g.said('LINES OF CODE READ: 0') && g.said('APPS SHIPPED:') && g.said('USERS:') && g.said('REVENUE: $0'));
  check('the game remembers what this player did', ['LOST TO THE SAME OUTLANE', 'APPS SHIPPED. 0 USERS', 'UNDO USED', 'APOLOGISED', 'LONGER THAN MOST OF YOUR APPS', 'RETURNING USER. ON PURPOSE', 'APPS EACH', 'CONFIDENT ANSWERS', 'VISITORS CAME', 'UNATTENDED AGENTS', 'BALLS UNDELETED', 'JACKPOTS. THE AGENTS', 'UNDO USED', 'IDEA GUY', 'IT WAS PROMPT TWO', 'NEVER BEEN SO WELL KNOWN', 'STILL COUNTS', 'WITHOUT BEING ASKED', 'THE CHEAP MODELS SAVED'].filter((t) => g.said(t)).length >= 2);
  check('after the third lost ball the reviewer asks', g.said('DID YOU READ ANY OF IT?'));
  check('the report bot filed facts and the PM noticed the rank', g.saidBy('ci') && g.saidBy('pm') && !g.said('CI BOT: ') && !g.said('PM: '));
  check('the last developer saw a ball with more than ten apps', g.saidBy('reviewer'));
  g.run(32);
  check('game over gives the launch recap and the bill', g.said('APPS SHIPPED') && g.said('WHAT WE LEARNED') && g.said('SPENT ON PLANS: $') && g.said('SECRETS LEAKED: 0'));
  check('the recap is about this session: its most popular app, its plan, its launch thread', g.said('MOST POPULAR APP: ') && g.said('. SPENT ON PLANS: $') && g.said(`"I BUILT ${g.S.apps} APPS IN ONE SITTING`), `${g.S.apps}`);
  check('the AI asks what we made and the numbers answer', g.run(6, () => g.said('WHAT DID WE MAKE?')) && g.said(`${g.S.apps} APPS. ${g.S.users} USER`) && g.said('IT SAYS DONE.') && g.saidBy('ai'));
  check('back to attract mode', g.run(12, () => g.S.phase === 'attract'));
}

// ---- 6b. ask it to apologise after a lost ball; mum phones on the next ball
{
  const g = make();
  g.game.startGame({ quirk: 'none' });
  g.run(20, () => g.sim.balls.length === 1 && !g.sim.balls[0].inLane);
  g.S.ballSave = 0;
  g.S.undo = false;
  g.S.gags.mum = true;
  const b = g.sim.balls[0];
  b.body.setTranslation({ x: -2.36, y: 2.2 }, true);
  b.body.setLinvel({ x: 0, y: -3 }, true);
  g.run(20, () => g.S.phase === 'bonus');
  check('a lost ball opens the apology window', g.S.apology.left > 0 && g.game.status().includes('APOLOGISE'));
  const score = g.S.score;
  for (let i = 0; i < 12; i++) g.fire('flipUp', { side: i % 2 ? 'left' : 'right' });
  check('it apologises every time it is asked, up to the limit', g.S.apology.n === SPEAKERS.apology.length && g.S.stats.asked === SPEAKERS.apology.length && g.said('I AM SO SORRY.') && g.said('SORRY LIMIT REACHED'));
  check('the project manager cuts in at the fifth apology', g.said('CAN WE MOVE ON?') && g.saidBy('pm'));
  check('apologies pay a little', g.S.score - score === 36000, `+${g.S.score - score}`);
  check('the next ball still starts', g.run(60, () => g.S.ball === 2 && g.S.phase === 'play'));
  check('mum phones on the next ball', g.run(8, () => g.said('MUM IS CALLING')) && g.S.gags.mumVisits === 1);
}

// ---- 6c. round 3: the shot chain, the one-save AUTOSAVE post, DO IT AGAIN BUT GOOD, TODAY'S LAUNCH, skipping the recap, quirks
{
  const g = make();
  g.game.startGame({ quirk: 'none' });
  g.run(0.2);
  g.S.ballSave = 9999;
  g.S.promptLit = false;
  g.fire('orbit', { side: 'left' });
  check('one shot is no chain yet', g.S.chain.count === 1 && g.S.chain.left > 0);
  let score = g.S.score;
  g.fire('orbit', { side: 'left' });
  const repeatPay = g.S.score - score;
  check('a repeated shot does not extend the chain', g.S.chain.count === 1);
  const left = g.S.chain.left;
  g.run(0.5);
  g.fire('orbit', { side: 'left' });
  check('a repeated shot does not buy more time either', g.S.chain.left < left);
  score = g.S.score;
  g.fire('rampDone', { id: 0 });
  check('a different shot raises the chain and pays base x count', g.S.chain.count === 2 && g.said('MAKE IT BETTER X2') && g.S.score - score >= 30000, `+${g.S.score - score} after ${repeatPay}`);
  g.fire('orbit', { side: 'left' });
  check('going back and forth between two shots does not extend it', g.S.chain.count === 2);
  g.fire('sling', { side: 'left' }); g.fire('bumper', { id: 0 }); g.fire('spin', { id: 0, count: 5 });
  check('slings, bumpers and spinners never extend it', g.S.chain.count === 2);
  g.fire('rampDone', { id: 1 });
  check('the third different shot is NO BUGS PLEASE X3', g.S.chain.count === 3 && g.said('NO BUGS PLEASE X3'));
  g.fire('orbit', { side: 'right' });
  check('the fourth is IT SAYS DONE X4', g.S.chain.count === 4 && g.said('IT SAYS DONE X4') && (g.S.userLit || g.game.status().includes('CHAIN X4')), g.game.status());
  score = g.S.score;
  g.fire('scoop');
  check('five different shots in a row pay the chain bonus and start over', g.S.stats.chains === 1 && g.S.chain.count === 0 && g.said('FIVE DIFFERENT SHOTS IN A ROW') && g.S.score - score >= 150000, `+${g.S.score - score}`);
  g.run(4, () => scoopFree(g));
  g.fire('orbit', { side: 'left' });
  g.fire('rampDone', { id: 0 });
  g.run(g.game.CHAIN_TIME + 0.5);
  check('the chain runs out when no different shot follows in time', g.S.chain.count === 0 && g.S.chain.left === 0);

  // the AUTOSAVE post saves once a ball
  g.S.multiball = false;
  for (let i = 0; i < 3; i++) g.fire('standup', { id: i, bank: 'fix' });
  for (let i = 0; i < 3; i++) g.fire('standup', { id: i, bank: 'fix' });
  check('the post is up', g.S.post > 0 && g.sim.state.postUp && !g.S.postUsed);
  g.run(20, () => g.sim.balls.some((x) => !x.held && !x.inLane));
  const b = g.sim.balls.find((x) => !x.held && !x.inLane);
  b.body.setTranslation({ x: TABLE.centerPost.x, y: TABLE.centerPost.y + 0.6 }, true);
  b.body.setLinvel({ x: 0, y: -4 }, true);
  check('a ball that hits the post uses it up', g.run(2, () => g.S.postUsed) && !g.sim.state.postUp && g.S.post === 0 && g.said('SAFETY NET USED') && g.said('IT NEVER SAYS WHAT IT SAVED') && g.S.stats.postSaves === 1);
  for (let i = 0; i < 3; i++) g.fire('standup', { id: i, bank: 'fix' });
  for (let i = 0; i < 3; i++) g.fire('standup', { id: i, bank: 'fix' });
  check('the post does not come back on the same ball', !g.sim.state.postUp && g.S.post === 0 && g.run(4, () => g.said('THE SAFETY NET IS OUT OF SAVES')));
}
{
  // DO IT AGAIN BUT GOOD: hold both flippers on the plunger; three shots pay double, the ball save is the price
  const g = make();
  g.game.startGame({ quirk: 'none' });
  const hold = { step: 0 };
  // do not plunge: hold the flippers while the ball waits
  for (let i = 0; i < 480 * 2; i++) {
    g.input.left = g.input.right = i > 100;
    g.sim.step(g.input);
    for (const ev of g.sim.takeEvents()) g.game.handle(ev);
    if (i % 8 === 0) g.game.update(DT * 8);
    if (i === 90) hold.lit = g.S.againLit && g.game.status().includes('DO IT AGAIN BUT GOOD');
  }
  g.input.left = g.input.right = false;
  check('the offer is open while the ball waits on the plunger', hold.lit === true);
  check('holding both flippers takes it: three double shots, no ball save', g.S.again === 3 && !g.S.saveArmed && !g.S.againLit && g.said('DO IT AGAIN BUT GOOD') && g.S.stats.agains === 1 && g.S.credits < 100);
  g.run(20, () => g.sim.balls.some((x) => !x.inLane));
  check('the sold ball save really is gone', g.S.ballSave === 0);
  g.S.ballSave = 9999;
  g.S.chain.left = 0;
  let score = g.S.score;
  g.fire('orbit', { side: 'right' });
  const doubled = g.S.score - score;
  g.S.chain.left = 0; g.fire('orbit', { side: 'right' });
  g.S.chain.left = 0; g.fire('orbit', { side: 'right' });
  check('three shots pay double', g.S.again === 0 && doubled >= 20000, `+${doubled}`);
  g.S.chain.left = 0;
  score = g.S.score;
  g.fire('orbit', { side: 'right' });
  check('the fourth pays the usual', g.S.score - score < doubled, `+${g.S.score - score} vs ${doubled}`);
}
{
  // TODAY'S LAUNCH: three small goals per ball, each worth +25% bonus, with a next-shot guide
  const g = make();
  g.game.startGame({ quirk: 'none' });
  g.run(0.2);
  g.S.ballSave = 9999;
  const list = g.S.launchList;
  check("every ball has a launch list of three, and ball 1 includes the easy one", list.total === 3 && new Set(list.items.map((it) => it.text)).size === 3 && list.items.some((it) => it.id === 'ship5'));
  check('the list is announced', g.run(8, () => g.said("TODAY'S LAUNCH")));
  check('a lit Prompt Box is the headline, and it names the list item too', g.S.guide?.kind === 'prompt' && g.S.guide.hint.includes(list.items[0].text));
  g.S.promptLit = false;
  g.run(0.1);
  check('the guide names the next shot', g.S.guide && g.S.guide.text === list.items[0].text && g.S.guide.hint.length > 5);
  if (g.S.guide.shot) check('the guide lights that shot', !!g.game.lit()[g.S.guide.shot]);
  g.S.time = 8;
  check('the idle status line shows the next list item', g.game.status().startsWith("TODAY'S LAUNCH 1/3"), g.game.status());
  // tick all three by doing what each asks
  const DO = {
    ship5: () => { for (let i = 0; i < 6; i++) g.fire('rampDone', { id: 1 }); },
    vague: () => { g.S.promptLit = true; g.intoScoop(); g.fire('flipUp', { side: 'right' }); g.run(9, () => g.S.mode); g.run(5, () => scoopFree(g)); g.S.mode && (g.S.mode.left = 0.01); g.run(1); },
    bed: () => { g.fire('spin', { id: 0, count: 60 }); g.run(20, () => g.sim.balls.some((x) => !x.held && !x.inLane)); g.fire('hammock', { strength: 5, ball: g.sim.balls.find((x) => !x.held && !x.inLane) }); g.run(4); g.S.overnight = 0.05; g.run(4); },
    signup: () => { for (let i = 0; i < 40 && !g.S.signupLit; i++) g.fire('orbit', { side: 'right' }); g.fire('orbit', { side: 'left' }); },
    yes: () => { for (let i = 3; i < 6; i++) g.fire('standup', { id: i, bank: 'yes' }); },
    fix: () => { for (let i = 0; i < 3; i++) g.fire('standup', { id: i, bank: 'fix' }); },
    chain3: () => { g.S.chain.left = 0; g.fire('orbit', { side: 'left' }); g.fire('rampDone', { id: 0 }); g.fire('rampDone', { id: 1 }); },
    launch: () => { g.S.multiball = false; g.fire('rampDone', { id: 1 }); },
    agent: () => { g.S.multiball = false; g.S.locks = 0; g.fire('rampDone', { id: 0 }); },
    ship: () => { for (const d of g.sim.drops) g.fire('drop', { id: d.id }); },
  };
  check('every launch item has a way to be done', list.items.every((it) => DO[it.id]));
  // every item of the pool can be ticked
  const all = ['ship5', 'vague', 'bed', 'signup', 'yes', 'fix', 'chain3', 'launch', 'agent', 'ship'];
  const stuck = [];
  for (const id of all) {
    g.S.launchList = { items: [{ id, text: id, done: false }, { id: id === 'bed' ? 'yes' : 'bed', text: 'other', done: false }], done: 0, total: 2 };
    g.S.multiball = false;
    g.S.ballSave = 9999;
    if (id === 'ship') for (const d of g.sim.drops) g.sim.setDrop(d.id, true);
    DO[id]();
    if (!g.S.launchList.items[0].done) stuck.push(id);
    g.run(1);
  }
  check('every item of the launch pool can be ticked', stuck.length === 0, stuck.join(' '));
  g.S.launchList = { items: [{ id: 'fix', text: 'TYPE "FIX IT"', done: false }, { id: 'yes', text: 'SAY YES TO ALL', done: false }], done: 0, total: 2 };
  g.S.multiball = false;
  DO.fix(); DO.yes();
  check('a ticked item gives a punchline and +25% bonus each', g.run(8, () => g.said("TODAY'S LAUNCH IS COMPLETE")) && g.said('LAUNCH LIST 1/2: DONE') && g.said('BONUS +50%') && g.S.stats.lists === 1);
  g.run(1);
  check('a finished list hands the headline to something else', g.S.guide?.kind !== 'list');
}
{
  // a press during the game-over recap skips it after three seconds
  const g = make();
  g.game.startGame({ quirk: 'none' });
  g.run(20, () => g.sim.balls.length === 1 && !g.sim.balls[0].inLane);
  g.S.ball = 3;
  g.S.ballSave = 0;
  g.S.undo = false;
  g.sim.balls[0].body.setTranslation({ x: -2.36, y: 2.2 }, true);
  g.sim.balls[0].body.setLinvel({ x: 0, y: -3 }, true);
  g.run(60, () => g.S.phase === 'over');
  check('the recap cannot be skipped at once', g.S.phase === 'over' && g.game.skipRecap() === false && g.S.phase === 'over');
  g.run(3.2);
  check('after three seconds a press skips the recap', g.game.skipRecap() === true && g.S.phase === 'attract');
  g.game.startGame({ quirk: 'none' });
  g.run(14);
  check('a new game after a skipped recap is not thrown back to attract', g.S.phase !== 'attract' && g.S.phase !== 'over', g.S.phase);
}
{
  // every game has a quirk, and each one changes something
  const seen = new Set();
  for (const q of QUIRKS) {
    const g = make();
    g.game.startGame({ quirk: q.id });
    g.run(0.2);
    if (g.S.quirk.id === q.id) seen.add(q.id);
    if (q.id === 'early') check('quirk: an agent showed up early', g.S.locks === 1);
    if (q.id === 'todo') { g.fire('orbit', { side: 'right' }); check('quirk: every app is a to-do app', g.S.lastApp.includes('TO-DO')); }
    if (q.id === 'sale') { g.fire('bumper', { id: 0 }); check('quirk: credits burn at half price', g.S.credits === 98.5, `${g.S.credits}`); }
    if (q.id === 'tired') { g.fire('spin', { id: 0, count: 10 }); check('quirk: bedtime comes twice as fast', g.S.sleepy === 50, `${g.S.sleepy}`); }
    if (q.id === 'viral') { g.S.chain.left = 0; const sc = g.S.score; g.fire('rampDone', { id: 1 }); check('quirk: the launch ramp pays double', g.S.score - sc >= 40000, `+${g.S.score - sc}`); }
    if (q.id === 'chatty') { g.fire('orbit', { side: 'right' }); check('quirk: chains last longer', g.S.chain.time === g.game.CHAIN_TIME + 2); }
    if (q.id === 'mum') check('quirk: mum is online, visitors click sooner', g.S.userIn === 4);
  }
  check('every quirk can start a game', seen.size === QUIRKS.length && QUIRKS.length >= 6);
  const g = make();
  g.game.startGame();
  check('a game draws a quirk and shows it on the first ball', QUIRKS.includes(g.S.quirk) && g.run(8, () => g.said(g.S.quirk.text)));
  // app names do not repeat quickly
  const names = [];
  for (let i = 0; i < 120; i++) { g.fire('scoop'); names.push(g.S.lastApp); g.S.promptLit = g.S.mysteryLit = false; }
  const h = make();
  h.game.startGame({ quirk: 'none' });
  const plain = [];
  for (let i = 0; i < 120; i++) { h.S.promptLit = h.S.mysteryLit = false; h.fire('scoop'); plain.push(h.S.lastApp); }
  check('120 apps have at least 70 different names', new Set(plain).size >= 70, `${new Set(plain).size}`);
  check('no app name twice in a row', plain.every((n, i) => i === 0 || n !== plain[i - 1]));
}

// ---- 7. captions and voice script stay in step; no line twice in a row
// ---- 9. round 4: YESBOT takes over, the user fuse and the rush, the paying stranger, the PM sharing the link
{
  const g = make();
  g.game.startGame({ quirk: 'none' });
  g.free();
  g.sim.balls.forEach((b) => b.body.setEnabled(false)); // parked: only the fired events play
  for (let i = 3; i < 6; i++) g.fire('standup', { id: i, bank: 'yes' });
  g.run(2);
  check('not on the first ball of a player who has not won a mode: YES TO ALL is just a yes', !g.S.takeover && g.said('YOU ACCEPTED:') && g.S.gags.yes === 0);
  g.S.stats.modesWon = 1;
  g.S.help.used = true; // the offer to help has its own check further down
  for (let i = 3; i < 6; i++) g.fire('standup', { id: i, bank: 'yes' });
  g.run(2, () => g.S.takeover);
  check('the first YES TO ALL of a game: YESBOT takes over', !!g.S.takeover && g.said('YESBOT TAKES OVER') && g.game.lit().scoop === 'NO, UNDO THAT' && g.game.status().includes('NO, UNDO THAT'));
  let score = g.S.score;
  g.fire('sling', { side: 'left' });
  check('during a takeover the multiplier is collected, not paid yet', g.S.score - score === 110 && g.S.takeover.pot === 110, `${g.S.score - score} ${g.S.takeover?.pot}`);
  g.run(6.5);
  check('it improves the table every 3 seconds and the multiplier rises', g.S.takeover?.mult === 3 && g.said('"I IMPROVED IT!"') && g.S.rewrites.length === 1 && g.S.rewrites[0].found && g.saidBy('ai'), `x${g.S.takeover?.mult}`);
  const random = Math.random;
  Math.random = () => 0.99; // the undo that does not work
  const left = g.S.takeover.left;
  g.fire('scoop');
  g.run(1.6);
  check('"no, undo that" can fail: it keeps going, with more time', !!g.S.takeover && g.said('UNDO FAILED') && g.S.takeover.left > left + 3 && g.S.stats.undoFails === 1);
  Math.random = () => 0.1;
  g.fire('rampDone', { id: 1 });
  const pot = Math.round(g.S.takeover.pot);
  score = g.S.score;
  g.fire('scoop');
  const scoopPay = g.S.score - score;
  g.run(1.6);
  Math.random = random;
  check('"no, undo that" works most of the time: paid at once, the table is as it was', !g.S.takeover && g.said('UNDONE') && g.S.rewrites.length === 0 && g.S.rules.sling === 110 && g.S.rules.ramp === 1
    && g.S.stats.takeoverUndos === 1 && pot > 0 && g.S.score - score >= pot + scoopPay, `pot ${pot} paid ${g.S.score - score}`);
  // left alone to the end: paid in full, and then it tidies up
  check('a takeover can be started again', g.game.startTakeover());
  g.S.bonusX = 3;
  g.S.locks = 0;
  g.S.sleepy = 0;
  g.S.lanes.fill(false);
  g.fire('rampDone', { id: 0 });
  g.S.takeover.left = 0.05;
  g.run(0.4);
  check('left alone it pays and then tidies up: something of yours is deleted', !g.S.takeover && g.said('YESBOT IS DONE: +') && g.said('THEN IT TIDIED UP. IT DELETED') && g.S.stats.takeoverRides === 1
    && (g.S.bonusX === 1 || g.S.locks === 0), `bonus x${g.S.bonusX}`);
  // the ball goes first: nothing is paid
  g.game.startTakeover();
  g.fire('rampDone', { id: 1 });
  score = g.S.score;
  while (g.sim.balls.length) g.sim.removeBall(g.sim.balls[0]);
  g.S.ballSave = 0;
  g.fire('drain', { x: 0 });
  check('losing the ball loses what the takeover had collected', !g.S.takeover && g.S.stats.takeoverLost === 1 && g.S.score === score && g.run(14, () => g.said('ITS CHANGES WERE NOT SAVED')));
  check('a new ball starts with the rules as new', g.run(20, () => g.S.ball === 2 && g.S.phase === 'play') && g.S.rewrites.length === 0 && g.S.broken.length === 0 && g.S.rules.bumper === 1);
}
{
  const g = make();
  g.game.startGame({ quirk: 'none', payAt: 3 });
  g.free();
  g.sim.balls.forEach((b) => b.body.setEnabled(false));
  g.S.orbitsToLock = 999;
  const click = () => { for (let i = 0; i < 60 && !g.S.signupLit; i++) g.fire('orbit', { side: 'right' }); return g.S.signupLit; };
  click();
  g.fire('orbit', { side: 'left' });
  g.fire('user');
  g.run(0.1);
  check('for three seconds the counter believes it: 1 app per user, balanced', g.S.ratio.balanced && g.S.ratio.text === '1 (BALANCED)');
  g.run(12, () => g.S.userLit && g.S.userBack);
  check('then it snaps back, and mum is online: the fuse is lit', !g.S.ratio.balanced && g.S.ratio.value === g.S.apps && g.said('YOUR MUM IS ONLINE') && g.S.userWindow === g.game.RETURN && g.game.RETURN === 20);
  let score = g.S.score;
  g.S.chain.left = 0;
  g.fire('rampDone', { id: 1 });
  check('every shot made while they watch pays extra', g.S.userBack?.ticks === 1 && g.said('YOUR MUM SAW THAT: +') && g.S.stats.keptTicks === 1 && g.S.score - score >= 20000 + 15000);
  g.fire('user');
  check('catching them again while they are online starts the rush', !!g.S.rush && g.S.stats.rushes === 1 && g.S.stats.kept === 1);
  g.run(3.4);
  score = g.S.score;
  g.fire('sling', { side: 'left' });
  check('ONE USER, ONLINE, RIGHT NOW: everything scores triple', g.said('ONE USER, ONLINE, RIGHT NOW') && g.S.score - score === 330 && g.S.ratio.rush > 0 && g.S.mult === LEVELS[g.S.level].mult + 0.25 + 2 && g.game.status().includes(`SCORE X${g.S.mult}`), `${g.S.score - score} x${g.S.mult}`);
  g.S.rush.left = 10.05;
  g.run(0.3);
  g.S.rush.left = 5.05;
  g.run(0.3);
  check('the project manager counts the traffic down', g.said('10 SECONDS OF TRAFFIC LEFT') && g.said('5 SECONDS!') && g.saidBy('pm'));
  g.S.rush.left = 0.05;
  g.run(0.3);
  check('then they log off', !g.S.rush && g.said('THEY LOGGED OFF') && g.S.ratio.rush === 0);
  check('the report bot corrects the counter once', g.run(15, () => g.said('APPS PER USER: 1. BALANCED.')) && g.saidBy('ci'));
  // the second user sees a ball go (it is saved) and leaves at once
  click();
  g.fire('orbit', { side: 'left' });
  g.fire('user');
  g.run(12, () => g.S.userLit && g.S.userBack);
  g.S.ballSave = 30;
  g.fire('drain', { x: 0 });
  check('a new user who sees the ball go leaves', g.S.users === 1 && !g.S.userBack && g.S.stats.scared === 1 && g.S.stats.churned === 1 && g.run(4, () => g.said('THEY SAW THE BALL GO')));
  g.S.ballSave = 0;
  g.S.pendingBalls = 0;
  // the third catch of this game is the stranger who pays
  click();
  g.fire('orbit', { side: 'left' });
  score = g.S.score;
  g.fire('user');
  g.run(0.1);
  check('once a game a stranger pays $1: revenue is no longer zero', g.said('A STRANGER PAID $1') && g.S.revenue.startsWith('$1.0') && g.S.score - score >= 1000000 && g.S.stats.paid === 1 && g.S.ratio.paid
    && g.S.users === 2 && !g.S.userBack && g.S.userWho.at(-1).kept, `${g.S.revenue} +${g.S.score - score}`);
  click();
  g.fire('orbit', { side: 'left' });
  g.fire('user');
  check('only once', g.S.stats.paid === 1 && g.S.users === 3);
}
{
  const g = make();
  g.game.startGame({ quirk: 'none' });
  g.free();
  g.sim.balls.forEach((b) => b.body.setEnabled(false));
  g.S.orbitsToLock = 999;
  g.S.signupLit = true; // somebody clicked long ago and was ignored
  g.S.extraIn = 999;
  for (let i = 0; i < 26; i++) g.fire('rampDone', { id: 1 }); // (the launch ramp: an orbit would show them the sign-up page)
  check('25 apps and no users: the PM shares the link', g.S.gags.pmShare && g.run(4, () => g.said('I SHARED YOUR LINK MYSELF')) && g.saidBy('pm'));
  g.fire('orbit', { side: 'left' });
  check('... and that visitor stays 6 seconds longer', g.S.userLit && g.S.userWindow === g.game.VISIT + 6);
}

// ---- 10. round 5: one capped multiplier, app value, SHIP ON FRIDAY, the last real developer, one headline, pause field
{
  const g = make();
  g.game.startGame({ quirk: 'none' });
  g.free();
  g.sim.balls.forEach((b) => b.body.setEnabled(false));
  g.S.orbitsToLock = 999;
  g.S.help.used = true;
  // app value: a few apps are free, then every unused app takes 2% off ramps and orbits
  for (let i = 0; i < 5; i++) g.fire('orbit', { side: 'right' });
  check('the first five apps cost nothing', g.S.saturation.value === 1 && g.S.saturation.text === '100%' && !g.S.saturation.low, g.S.saturation.text);
  for (let i = 0; i < 10; i++) g.fire('orbit', { side: 'right' });
  check('after that every unused app takes 2% off', g.S.saturation.value === 0.8 && g.S.saturation.text === '80%', g.S.saturation.text);
  g.S.chain.left = 0;
  let score = g.S.score;
  const x = g.S.mult;
  g.fire('orbit', { side: 'right' });
  check('a ramp or orbit pays that much less', g.S.score - score === Math.round(10000 * x * 0.8) && g.said('APP VALUE 80%'), `+${g.S.score - score} at x${x}`);
  check('the project manager says so', g.run(8, () => g.said('APPS ARE WORTH LESS NOW')) && g.saidBy('pm') && g.said('RAMPS AND ORBITS PAY 78%'));
  for (let i = 0; i < 40; i++) g.fire('orbit', { side: 'right' });
  check('it stops at 40%', g.S.saturation.value === 0.4 && g.S.saturation.low && g.run(30, () => g.said('THE MARKET IS FULL')), g.log.say.slice(-12).map((x) => x[0]).join(' | '));
  g.S.signupLit = true;
  g.fire('orbit', { side: 'left' });
  g.fire('user');
  check('a caught user makes the apps worth 100% again', g.S.saturation.value === 1 && g.said('APP VALUE BACK TO 100% (IT WAS 40%)'));
  // the multiplier adds up and stops at MAX
  g.S.userLit = false;
  g.S.userBack = null;
  g.run(0.1);
  check('the multiplier is rank plus a quarter per user', g.S.mult === LEVELS[g.S.level].mult + 0.25 && !g.S.multMax, `${g.S.mult}`);
  g.S.rush = { left: 10, time: 15, users: 1, called: 0, from: 0 };
  g.run(0.1);
  check('a rush adds 2, it does not triple the rank', g.S.mult === LEVELS[g.S.level].mult + 2.25, `${g.S.mult}`);
  g.S.users = 40;
  g.run(0.1);
  check('whatever is running, it never goes past MAX X8', g.S.mult === g.game.MAX_X && g.game.MAX_X === 8 && g.S.multMax);
  g.S.chain.left = 0;
  g.S.saturation.idle = 0;
  score = g.S.score;
  g.S.userIn = 999;
  g.fire('orbit', { side: 'right' });
  check('... and a shot is paid at exactly that', g.S.score - score === 80000, `+${g.S.score - score}`);
  g.S.users = 1;
  g.S.stats.modesWon = 1;
  g.S.rush = null;
  g.S.promptLit = false; // (left lit, YESBOT would start a mode by itself during the wait)
  g.run(16); // whatever the other voices still had to say about all those apps
  g.log.say.length = 0;
  check('a takeover can start', g.game.startTakeover());
  g.S.rush = { left: 10, time: 15, users: 1, called: 0, from: 0 };
  score = g.S.score;
  g.fire('sling', { side: 'left' });
  check('the takeover pot ignores the rush', g.S.score - score === 330 && g.S.takeover.pot === 110, `${g.S.score - score} pot ${g.S.takeover.pot}`);
  check('the last real developer watches it happen', g.run(9, () => g.saidBy('reviewer')) && (g.said('HE IS TYPING A LONG MESSAGE') || g.said('HE SAW YOU SAY YES TO EVERYTHING')) && g.S.stats.watched >= 1);
  // one headline, the most urgent thing first
  g.S.rush = null;
  g.S.signupLit = true;
  g.S.broken = ['ramp'];
  g.run(0.1);
  check('the headline: a takeover comes before everything', g.S.guide.kind === 'takeover' && g.S.guide.shot === 'scoop' && g.S.headline.includes('NO, UNDO THAT'));
  g.S.takeover = null;
  g.S.mode = null;
  g.S.multiball = false;
  g.S.retry = null;
  g.S.tag.lit = false;
  g.run(0.1);
  check('... then a click on the link', g.S.guide.kind === 'signup' && g.S.guide.shot === 'orbitL');
  g.S.signupLit = false;
  g.run(0.1);
  check('... then a broken shot', g.S.guide.kind === 'broken' && g.S.headline.includes('PUBLISH RAMP IS BROKEN'));
  g.S.broken = [];
  g.S.mode = null;
  g.S.promptLit = true;
  g.run(0.1);
  check('... then a lit Prompt Box', g.S.guide.kind === 'prompt', g.S.guide?.kind);
  g.S.promptLit = false;
  g.run(0.1);
  check('... then the launch list', g.S.guide.kind === 'list' && g.S.guide.text === g.S.launchList.items.find((it) => !it.done).text, g.S.guide?.kind);
  g.S.paused = true;
  check('the status line knows when the game is paused', g.game.status().startsWith('PAUSED. THE AI IS WAITING.'));
  g.S.paused = false;
}
{
  // SHIP ON FRIDAY: hold both flippers in the Prompt Box
  const g = make();
  g.game.startGame({ quirk: 'none' });
  g.S.promptLit = false;
  g.S.help.used = true;
  g.intoScoop();
  g.run(0.1);
  check('no Friday on the first ball of a player who has not won a mode', !g.S.fridayLit);
  check('the first mode menu of a game never holds the two table-bending modes', (() => {
    for (let i = 0; i < 12; i++) {
      const h = make();
      h.game.startGame({ quirk: 'none' });
      h.intoScoop();
      if (!h.S.choosing || h.S.choosing.options.some((id) => id === 'better' || id === 'fixit')) return false;
    }
    return true;
  })());
  g.run(6, () => !g.sim.balls.some((b) => b.held));
  g.S.stats.modesWon = 1;
  g.S.promptLit = g.S.mysteryLit = false;
  g.S.multiball = false;
  g.S.retry = null;
  g.S.gags.pickIn = 99; // no model picker on this visit
  g.intoScoop();
  g.run(0.1);
  check('SHIP ON FRIDAY is on offer in the Prompt Box', g.S.fridayLit && g.game.status().includes('SHIP ON FRIDAY'), g.game.status());
  g.input.left = g.input.right = true;
  check('holding both flippers takes it', g.run(1.5, () => g.S.friday) && g.said('SHIP ON FRIDAY') && g.said('WHAT COULD GO WRONG') && g.S.stats.fridays === 1 && !g.S.fridayLit);
  g.input.left = g.input.right = false;
  g.S.ballSave = 20;
  g.run(0.2);
  check('there is no ball save on a Friday', g.S.ballSave === 0);
  for (let i = 0; i < 6; i++) g.fire('standup', { id: i % 3, bank: 'fix' });
  check('... and no safety net', !g.sim.state.postUp && g.S.post === 0 && g.run(4, () => g.said('NO SAFETY NET ON A FRIDAY')));
  g.run(8, () => !g.sim.balls.some((b) => b.held));
  g.sim.balls.forEach((b) => b.body.setEnabled(false));
  g.S.chain.left = 0;
  g.S.orbitsToLock = 999;
  const worth = g.S.saturation.value;
  const x = g.S.mult;
  const score = g.S.score;
  g.fire('orbit', { side: 'right' });
  check('ramps and orbits pay double', g.S.score - score === Math.round(20000 * x * worth) && g.said('FRIDAY: DOUBLE') && g.game.lit().orbitR === 'FRIDAY X2', `+${g.S.score - score}`);
  check('the last real developer cancels his weekend', g.run(8, () => g.said('YOU SHIPPED ON A FRIDAY')) && g.saidBy('reviewer'));
  g.S.ballSave = 20; // a ball save handed out in the same instant does not count either
  while (g.sim.balls.length) g.sim.removeBall(g.sim.balls[0]);
  g.fire('drain', { x: 0 });
  check('the ball is simply gone: THE DATABASE IS FINE. PROBABLY.', g.S.phase === 'bonus' && !g.S.friday && g.said('THE DATABASE IS FINE. PROBABLY.') && g.said('SHIPPING ON FRIDAY EARNED +') && g.saidBy('ai'));
  check('the next ball is an ordinary day, and Friday can be had again', g.run(25, () => g.S.ball === 2 && g.S.phase === 'play') && !g.S.friday && !g.S.fridayUsed);
}
{
  // the last real developer offers to help: once a ball, the left inlane
  const g = make();
  g.game.startGame({ quirk: 'none' });
  g.free();
  g.sim.balls.forEach((b) => b.body.setEnabled(false));
  g.S.stats.modesWon = 1;
  g.S.broken = ['ramp'];
  g.S.ballTime = 7;
  g.run(4, () => g.S.help.lit);
  check('when something is wrong he offers to help', g.S.help.lit && g.said('HE OFFERS TO HELP') && g.saidBy('reviewer') && g.game.lit().inlaneL === 'HE OFFERS TO HELP' && g.S.stats.helpOffers === 1);
  const score = g.S.score;
  g.fire('inlane', { side: 'right' });
  check('the right inlane is not him', g.S.help.lit);
  g.fire('inlane', { side: 'left' });
  check('the left inlane lets him look: small pay, and one thing is quietly put right', !g.S.help.lit && g.S.broken.length === 0 && g.S.stats.helped === 1 && g.S.score - score === 2000 + 2000 + 5000, `+${g.S.score - score}`);
  g.S.ballTime = 99;
  g.run(1);
  check('once a ball', !g.S.help.lit && g.S.stats.helpOffers === 1);
  const h = make();
  h.game.startGame({ quirk: 'none' });
  h.free();
  h.sim.balls.forEach((b) => b.body.setEnabled(false));
  h.S.stats.modesWon = 1;
  h.S.ballTime = 31;
  h.run(4, () => h.S.help.lit);
  h.S.help.left = 0.05;
  h.run(0.3);
  check('ignoring him is remembered', !h.S.help.lit && h.S.stats.helpIgnored === 1 && h.run(8, () => h.said('HE WAITED BY THE LEFT INLANE')));
  h.S.ball = 3;
  h.S.ballSave = 0;
  while (h.sim.balls.length) h.sim.removeBall(h.sim.balls[0]);
  h.fire('drain', { x: 0 });
  check('... and the recap says how often he was right', h.run(60, () => h.said('THE LAST REAL DEVELOPER OFFERED TO HELP 1 TIME')) && h.said('HE WAS RIGHT ABOUT 1 THING.'));
}

// ---- 11. round 6: the sign-up page on either orbit, the list that ticks itself, TRY AGAIN, YESBOT starting by itself,
// ULTRA MODE and its token meter, the model picker, downloads, the anti-AI crowd, the news ticker, the shooter lane
{
  const fresh = () => {
    const g = make();
    g.game.startGame({ quirk: 'none' });
    g.free();
    g.S.ballSave = 9999;
    g.S.orbitsToLock = 999;
    g.S.userIn = 999;
    g.S.help.used = true;
    return g;
  };
  const park = (g) => g.sim.balls.forEach((b) => b.body.setEnabled(false)); // the ball stays where it is, in play
  {
    const g = fresh();
    park(g);
    g.S.promptLit = false;
    g.S.signupLit = true;
    check('either orbit is lit as the sign-up page', g.game.lit().orbitL === 'SIGN-UP PAGE' && g.game.lit().orbitR === 'SIGN-UP PAGE');
    g.fire('orbit', { side: 'right' });
    check('the RIGHT orbit shows the sign-up page too', g.S.userLit && !g.S.signupLit && g.said('SOMEBODY IS LOOKING AT YOUR APP'));
    g.S.userLit = false;
    g.S.chain.left = 0;
    // two different shots in a row: YESBOT ticks the next thing on the list
    const first = g.S.launchList.items.find((it) => !it.done && it.id !== 'chain3');
    g.fire('orbit', { side: 'left' }); g.fire('rampDone', { id: 1 });
    check('two different shots in a row tick the next list item', first.done && g.S.stats.autoTicks === 1 && g.run(3, () => g.said('TICKED "')) && g.said('NOBODY CHECKED'));
    g.fire('orbit', { side: 'right' });
    check('... once per chain: the third shot is the chain, not another tick', g.S.stats.autoTicks === 1 && g.S.chain.count === 3);
  }
  {
    // TRY AGAIN, SAME PROMPT
    const g = fresh();
    check('a mode starts (for the retry)', startMode(g, 'jason'));
    g.run(5, () => scoopFree(g));
    g.S.mode.left = 0.01;
    g.run(0.5, () => !g.S.mode);
    check('a mode that failed can be had again at the Prompt Box', g.S.retry?.id === 'jason' && g.game.lit().scoop === 'TRY AGAIN' && g.said('TRY AGAIN, SAME PROMPT') && g.S.stats.modesFailed === 1 && !g.S.promptLit);
    g.run(0.1);
    check('... and that is the headline', g.S.guide?.kind === 'retry' && g.S.guide.shot === 'scoop', g.S.guide?.kind);
    g.intoScoop();
    check('the Prompt Box restarts it without a menu', g.S.mode?.id === 'jason' && g.S.mode.retried && !g.S.retry && !g.S.choosing && g.S.stats.retries === 1);
    g.run(5, () => scoopFree(g));
    g.S.mode.asked = true;
    g.S.mode.left = 0.01;
    g.run(0.5, () => !g.S.mode);
    check('a second failure is final: the Prompt Box is simply lit again', !g.S.retry && g.S.promptLit && g.S.stats.modesFailed === 2);
    g.S.promptLit = false;
    g.S.retry = { id: 'jason', name: 'WHO IS THIS JASON?', left: 0.2, time: g.game.RETRY_TIME };
    park(g);
    g.run(0.6);
    check('the offer runs out after a few seconds', !g.S.retry && g.S.promptLit && g.game.RETRY_TIME === 10);
  }
  {
    // a mode that got somewhere still pays when the ball is lost; then the news ticker
    const g = fresh();
    check('a mode starts (for the lost ball)', startMode(g, 'better'));
    g.run(5, () => scoopFree(g));
    g.fire('orbit', { side: 'right' });
    const won = g.S.stats.modesWon;
    g.S.ballSave = 0;
    g.S.undo = false;
    while (g.sim.balls.length) g.sim.removeBall(g.sim.balls[0]);
    g.S.pendingBalls = 0;
    g.fire('drain', { x: 0 });
    check('a mode with progress pays its share when the ball is lost', g.S.phase === 'bonus' && g.S.stats.modesWon === won + 1 && g.S.stats.lostBallWins === 1 && g.said('THE BALL IS GONE. BUT IT SAYS DONE.') && !g.S.retry);
    check('between balls: WHAT SHIPPED THIS WEEK', g.run(30, () => g.said('WHAT SHIPPED THIS WEEK')) && NEWS.some(([main]) => main === g.S.news.main) && g.S.news.left > 0 && g.S.stats.news === 1);
    check('the news is 30 lines or more, all different, and the picker has two good models', NEWS.length >= 30 && new Set(NEWS.map((n) => n[0])).size === NEWS.length
      && MODELS.filter((m) => m.good).length === 2 && MODELS.filter((m) => !m.good).length >= 3);
  }
  {
    // nobody shoots the lit Prompt Box: YESBOT starts something by itself, and later the finale too
    const g = fresh();
    park(g);
    check('the Prompt Box is lit and waiting', g.S.promptLit && !g.S.mode);
    check('left alone, YESBOT starts a mode by itself', g.run(g.game.PROMPT_IDLE + 4, () => g.S.mode) && g.S.stats.autoModes === 1 && g.said('YOU TYPED NOTHING') && !['better', 'fixit'].includes(g.S.mode.id), g.S.mode?.id);
    g.S.mode.hits = 1;
    g.S.mode.left = 0.01;
    g.run(0.5, () => !g.S.mode);
    check('a won mode lights the Prompt Box again at once', g.S.promptLit && !g.S.retry);
    for (const mo of MODES.slice(0, WIZARD_AT)) g.S.played.add(mo.id);
    g.S.signupLit = g.S.userLit = false;
    check('... and the finale does not wait for ever either', g.run(g.game.PROMPT_IDLE + 4, () => g.S.mode?.wizard) && g.S.stats.autoFinales === 1 && g.said('WENT AHEAD WITHOUT YOU'));
  }
  {
    // ULTRA MODE: multiball burns tokens
    const g = fresh();
    g.S.promptLit = false;
    g.fire('rampDone'); g.fire('rampDone'); g.fire('rampDone');
    check('the third agent is GOING ULTRA with a full token meter', g.S.multiball && g.S.ultra && g.S.tokens === 100 && g.said('GOING ULTRA') && g.said('WHAT COULD IT COST?') && !g.said('PARALLEL AGENTS') && g.S.stats.ultras === 1);
    check('the Prompt Box sells tokens meanwhile', g.game.lit().scoop === 'BUY TOKENS' && g.game.lit().ramp.startsWith('JACKPOT'));
    g.fire('rampDone');
    check('a jackpot costs a slice of the meter', g.S.tokens === 100 - g.game.ULTRA_JACKPOT && g.said('TOKENS 92%'));
    g.run(3);
    const agents = g.S.ultra.agents;
    check('every ball in play burns tokens', g.S.tokens < 90 && agents >= 2 && Math.abs(g.S.ultra.burn - g.game.ULTRA_BURN * agents) < 1e-9 && g.game.status().includes('TOKENS'), `${g.S.tokens} agents ${agents}`);
    g.run(0.1);
    check('the headline shows the meter', g.S.guide?.kind === 'multiball' && g.S.guide.text.startsWith('ULTRA MODE: TOKENS'), g.S.guide?.text);
    g.S.ballSave = 0;
    g.S.tokens = 50;
    const plan = g.S.plan;
    g.fire('scoop');
    check('the Prompt Box buys more (the plan goes up)', g.S.tokens > 85 && g.S.plan === plan + 1 && g.said('BOUGHT MORE TOKENS') && g.S.stats.tokensBought === 1, `${g.S.tokens}`);
    g.run(2, () => g.sim.balls.filter((b) => !b.held && !b.inLane).length >= 3);
    const before = g.sim.balls.length + g.S.pendingBalls;
    if (before >= 3) {
      g.sim.removeBall(g.sim.balls.find((b) => !b.held && !b.inLane));
      g.fire('drain', { x: 0 });
    }
    check('losing a ball is laying off an agent', before < 3 || (g.said('LAYING OFF AN AGENT') && g.S.multiball && g.S.stats.laidOff === 1), `${before}`);
    g.S.ballSave = 9999;
    g.S.tokens = 0.3;
    check('at zero ULTRA MODE ends itself', g.run(3, () => !g.S.multiball) && !g.S.ultra && g.said('OUT OF TOKENS') && g.said('THAT WAS PROMPT TWO') && g.S.stats.tokensOut === 1 && g.S.phase === 'play');
    check('... with a receipt', g.run(5, () => g.said('ULTRA MODE: THE RECEIPT')) && g.said('TOKENS USED: ALL OF THEM') && g.said('RESULT: '));
    check('the balls that are left play on as ordinary balls', g.S.phase === 'play' && g.sim.balls.length >= 1 && !g.S.multiball);
  }
  {
    // THE MODEL PICKER
    const g = fresh();
    g.S.promptLit = g.S.mysteryLit = false;
    g.S.gags.pickIn = 1;
    g.intoScoop();
    const ch = g.S.choosing;
    const isGood = (id) => MODELS.find((m) => m.id === id)?.good;
    check('the Prompt Box asks which model: one good one, two cheap ones, a cheap one first', ch?.kind === 'model' && ch.options.length === 3 && ch.options.filter(isGood).length === 1 && !isGood(ch.options[0])
      && g.said('WHICH MODEL?') && g.game.status().startsWith('PICK A MODEL'), ch?.options.join(' '));
    const apps = g.S.apps;
    check('doing nothing picks by price: saved $0.40, lost the app', g.run(8, () => !g.S.choosing) && g.S.stats.modelsCheap === 1 && g.said('SAVED $0.40. LOST THE APP.') && g.said('YOU PICKED BY PRICE') && g.S.apps === apps - 1);
    check('the ball comes back out after the answer', g.run(6, () => scoopFree(g)));
    const pickGood = () => {
      g.S.gags.pickIn = 1;
      g.S.promptLit = g.S.mysteryLit = false;
      g.S.retry = null;
      g.run(1);
      if (!g.intoScoop() || g.S.choosing?.kind !== 'model') return '';
      const c = g.S.choosing;
      c.index = c.options.findIndex(isGood);
      c.touched = true;
      c.left = 0.01;
      const id = c.options[c.index];
      g.run(0.2, () => !g.S.choosing);
      g.run(6, () => scoopFree(g));
      return id;
    };
    const credits = g.S.credits;
    const list = g.S.launchList.done;
    const one = pickGood();
    check('a good model costs credits and does the job', !!one && g.S.stats.modelsGood === 1 && g.said('DID THE JOB') && g.S.credits < credits && g.S.launchList.done === list + 1, one);
    check('... and it noticed where you had been', g.said('WELCOME BACK. WE SAW EVERYTHING.'));
    const two = pickGood();
    check('the menu then offers the other good one, and asking it pays double', !!two && two !== one && g.S.stats.modelsOther === 1 && g.said('YOU ASKED THE OTHER ONE'), `${one} ${two}`);
    // once per mode the box asks which model should help, and a good one does a piece of the mode
    check('a mode starts (for the picker)', startMode(g, 'better'));
    g.run(5, () => scoopFree(g));
    check('in a mode the Prompt Box reads PICK A MODEL', g.game.lit().scoop === 'PICK A MODEL');
    g.S.gags.pickIn = 99;
    g.intoScoop();
    const c = g.S.choosing;
    check('the picker opens once per mode', c?.kind === 'model' && g.S.mode.asked);
    if (c) {
      c.index = c.options.findIndex(isGood);
      c.touched = true;
      c.left = 0.01;
      g.run(0.2, () => !g.S.choosing);
    }
    check('a good model does a piece of the mode', g.S.mode?.hits === 1 && g.said('IT DID A PIECE OF MAKE IT BETTER FOR YOU'));
  }
  {
    // DOWNLOADS: the bumpers
    const g = fresh();
    park(g);
    g.S.promptLit = false;
    const x = g.S.mult;
    let score = g.S.score;
    g.fire('bumper', { id: 0 });
    check('a bumper hit is a download and pays 8,000', g.S.downloads === 1 && g.S.score - score === 8000 * x, `+${g.S.score - score}`);
    score = g.S.score;
    g.fire('bumper', { id: 1 });
    check('... and a little more each time on this ball', g.S.score - score === 9000 * x && g.S.bumperValue === 10000);
    for (let i = 0; i < 8; i++) g.fire('bumper', { id: i % 3 });
    check('every tenth download is A USER?', g.S.downloads === 10 && g.said('A USER?') && g.S.stats.crawlers === 1 && g.S.users === 0);
    check('... it was a crawler', g.run(3, () => g.said('IT WAS A CRAWLER')) && g.said('STILL COUNTS'));
    for (let i = 0; i < 30; i++) g.fire('orbit', { side: 'right' });
    g.S.signupLit = g.S.userLit = false;
    const low = g.S.saturation.value;
    for (let i = 0; i < 4; i++) g.fire('bumper', { id: 0 });
    check('while apps are worth little, downloads buy APP VALUE back: 1% a hit', low < 0.75 && Math.abs(g.S.saturation.value - (low + 0.04)) < 1e-9 && g.S.stats.valueFromDownloads === 4, `${low} -> ${g.S.saturation.value}`);
  }
  {
    // the anti-AI crowd: reviews, a boycott, the tag, the handmade dev
    const g = fresh();
    park(g);
    g.S.promptLit = false;
    for (let i = 0; i < 5; i++) g.fire('orbit', { side: 'right' });
    check('the first apps get no reviews', g.S.reviews === 0 && g.S.reviewsLabel === 'NO REVIEWS YET');
    g.fire('orbit', { side: 'right' });
    check('then the reviews come in, from people who have not played it', g.S.reviews >= 2 && g.S.reviewsLabel === 'MOSTLY NEGATIVE (NOBODY HAS PLAYED IT)', g.S.reviewsLabel);
    g.S.reviews = 39;
    const score = g.S.score;
    g.fire('orbit', { side: 'right' });
    check('enough reviews and there is a boycott: it pays', g.run(3, () => g.said('A BOYCOTT!')) && g.said('FOURTEEN PEOPLE WHO KNOW YOUR NAME') && g.S.stats.boycotts === 1 && g.S.score > score + 75000 && g.S.userIn <= 2);
    check('the MADE WITH AI tag is on offer at the right inlane', g.S.tag.lit && g.game.lit().inlaneR === 'HIDE THE AI TAG' && g.run(0.1) && (g.S.guide.kind === 'tag' || g.S.signupLit));
    check('the handmade dev posts about it', g.run(14, () => g.saidBy('handmade')) && g.said('THE HANDMADE DEV'));
    g.fire('inlane', { side: 'right' });
    check('the right inlane hides the tag', !g.S.tag.lit && g.S.tag.hidden === g.game.TAG_HIDE && g.said('"MADE WITH AI" TAG: HIDDEN') && g.S.stats.tagHidden === 1);
    g.S.chain.left = 0;
    g.S.signupLit = g.S.userLit = false;
    const worth = g.S.saturation.value;
    const s2 = g.S.score;
    g.fire('orbit', { side: 'right' });
    check('ramps and orbits pay double while it is hidden', g.S.score - s2 === Math.round(10000 * g.S.mult * 2 * worth) && g.said('TAG HIDDEN: DOUBLE'), `+${g.S.score - s2}`);
    const reviews = g.S.reviews;
    for (let i = 0; i < 60 && g.S.tag.hidden > 0; i++) g.fire('orbit', { side: 'right' });
    check('sooner or later somebody zooms in on the hands', g.S.stats.tagFound === 1 && g.S.tag.hidden === 0 && g.S.reviews >= reviews + 66 && g.run(3, () => g.said('SOMEBODY ZOOMED IN ON THE HANDS')));
    g.S.signupLit = g.S.userLit = false;
    g.game.boycott(1);
    check('a second boycott puts the tag on offer again', g.S.tag.lit && g.S.stats.boycotts === 2);
    check('not hiding it is wearing it: more reviews, a little for honesty', g.run(g.game.TAG_TIME + 2, () => g.said('YOU WORE THE TAG')) && g.S.stats.tagWorn === 1 && !g.S.tag.lit);
  }
  {
    // a ball that drops back into the shooter lane while another is being launched belongs to the plunger again
    const g = fresh();
    const b = g.sim.spawnBall(TABLE.right + 0.25, 5);
    g.run(0.05);
    check('a ball in the shooter lane is the plunger\'s again', b.inLane);
    check('... and is fired straight back into play', g.run(8, () => !b.inLane && g.sim.balls.includes(b)) || !g.sim.balls.includes(b));
  }
  {
    // Upper Flipper Cross-Ship Combo
    const g = fresh();
    park(g);
    g.S.promptLit = false;
    g.S.signupLit = false;
    g.S.upperWindow = 0;
    g.fire('upperFlip');
    check('upperFlip opens the cross-ship window', g.S.upperWindow > 2);
    const score = g.S.score;
    const apps = g.S.apps;
    g.fire('orbit', { side: 'left' });
    check('left/upper shot inside upperWindow triggers CROSS-SHIPPED!',
      g.S.stats.crossShips === 1 && g.S.upperWindow === 0 && g.S.apps >= apps + 2 && g.S.score >= score + 35000 && g.said('CROSS-SHIPPED!'));
    g.fire('upperFlip');
    g.run(2.4);
    check('upperWindow expires cleanly', g.S.upperWindow === 0);
    g.fire('upperFlip');
    g.fire('orbit', { side: 'right' });
    check('right orbit does not consume cross-ship', g.S.stats.crossShips === 1 && g.S.upperWindow > 0);
    g.fire('user');
    check('REAL USER target completes cross-ship combo', g.S.stats.crossShips === 2 && g.S.upperWindow === 0);
    g.fire('upperFlip');
    g.fire('rampDone', { id: 1 });
    check('center launch ramp completes cross-ship combo', g.S.stats.crossShips === 3 && g.S.upperWindow === 0);
    g.fire('upperFlip');
    g.fire('hammock', { strength: 5 });
    check('hammock completes cross-ship combo', g.S.stats.crossShips === 4 && g.S.upperWindow === 0);
    g.fire('upperFlip');
    for (const d of g.sim.drops) g.sim.setDrop(d.id, true);
    for (const d of g.sim.drops) g.fire('drop', { id: d.id });
    check('SHIP IT drop bank completion completes cross-ship combo', g.S.stats.crossShips === 5 && g.S.upperWindow === 0);
  }
  {
    // Hallucination Magnet
    const g = fresh();
    const b = g.sim.balls.find((x) => !x.held && !x.inLane);
    g.S.magnet.armed = true;
    g.S.magnet.cooldown = 0;
    g.run(0.02);
    check('armed magnet is lit as HALLUCINATE', g.game.lit().magnet === 'HALLUCINATE');
    const score = g.S.score;
    const apps = g.S.apps;
    g.fire('magnet', { ball: b, speed: 6 });
    check('magnet catches ball, awards hallucination, and starts cooldown',
      b.held === 'magnet' && g.S.stats.hallucinations === 1 && !g.S.magnet.armed && g.S.magnet.cooldown === 14
      && g.S.apps === apps + 1 && g.S.score >= score + 25000 && g.said('HALLUCINATION!'));
    const released = g.run(1.1, () => !b.held);
    check('magnet releases ball upward after 0.85s', released && !b.held && b.body.linvel().y > 5, `${b.held} vy=${b.body.linvel().y.toFixed(2)}`);
    g.S.magnet.armed = false;
    g.S.spins = 14;
    g.fire('spin', { id: 0, count: 1 });
    check('every 15 spins re-arms the magnet', g.S.magnet.armed);
  }
  {
    // Active Skill Shot & Soft Plunge
    const g = make();
    g.game.startGame({ quirk: 'none' });
    const stepNoPlunge = (seconds, until) => {
      for (let i = 0; i < seconds * 480; i++) {
        g.sim.step(g.input);
        for (const ev of g.sim.takeEvents()) g.game.handle(ev);
        if (i % 8 === 0) g.game.update(DT * 8);
        if (until?.()) return true;
      }
      return !until;
    };
    stepNoPlunge(0.15);
    const lane0 = g.S.skillLane;
    check('ball starts on plunger with a skill shot lane', lane0 >= 0 && g.sim.balls.some((b) => b.inLane));
    g.fire('flipUp', { side: 'right' });
    check('right flipUp rotates skillLane forward while in shooter lane', g.S.skillLane === (lane0 + 1) % 4);
    g.fire('flipUp', { side: 'left' });
    check('left flipUp rotates skillLane back while in shooter lane', g.S.skillLane === lane0);
    const score = g.S.score;
    const apps = g.S.apps;
    const plunged = g.sim.plunge(0.25);
    stepNoPlunge(4, () => g.said('ONE-PROMPT PROTOTYPE!'));
    check('soft plunge (power 0.25) clears gate and awards ONE-PROMPT PROTOTYPE!',
      plunged && g.said('ONE-PROMPT PROTOTYPE!') && g.said('SOFT LAUNCH SKILL SHOT') && g.S.skillLane === -1 && g.S.lastPlungePower === 0 && g.S.apps >= apps + 1 && g.S.score >= score + 75000);
  }
}

for (const [cue, list] of Object.entries(LINES)) {
  check(`captions match script.json: ${cue}`, script.vo[cue]?.length === list.length, `${list.length} captions, ${script.vo[cue]?.length} lines`);
  const off = list.map((text, i) => (!text !== !!script.vo[cue]?.[i]?.unused ? i : -1)).filter((i) => i >= 0);
  check(`retired lines are the ones marked unused: ${cue}`, off.length === 0, off.join(' '));
  check(`the pool is at least 8 deep or fully used: ${cue}`, list.filter(Boolean).length >= Math.min(8, list.length - 1), `${list.filter(Boolean).length}`);
}
for (const [cue, pool] of Object.entries(SPEAKERS)) {
  check(`the other voices are in step with script.json: ${cue}`, script.vo[cue]?.length === pool.length, `${pool.length} lines, ${script.vo[cue]?.length} in the script`);
}
for (const [cue, ids] of Object.entries(RETIRED)) {
  check(`retired voice lines are marked unused: ${cue}`, ids.every((i) => script.vo[cue][i].unused));
}
{
  // nothing from the old ordinary-programmer game may be shown or asked for any more
  const src = readFileSync(new URL('../src/game.js', import.meta.url), 'utf8').replace(/\/\/.*$/gm, '').replace(/^.*defineProperty.*$/gm, '');
  const old = ['RUBBER DUCK', 'CAFFEINE', 'COFFEE', 'GIT ', 'MERGE CONFLICT', 'REFACTOR', 'RATE LIMITED', 'INTERN', 'PRINCIPAL', 'POST MORTEM', 'COMMIT', 'PULL REQUEST', 'CODE REVIEW']
    .filter((word) => src.toUpperCase().includes(word) && !(word === 'INTERN' && !/INTERN(?!\.|ET)/.test(src.toUpperCase().replace('AND INTERN.', ''))));
  check('no text of the old programmer theme is left in the rules', old.length === 0, old.join(', '));
}
{
  const g = make();
  g.game.startGame({ quirk: 'none' });
  g.run(0.2);
  g.S.ballSave = 9999;
  const texts = [];
  for (let i = 0; i < 200; i++) {
    g.log.say.length = 0;
    g.log.voice.length = 0;
    g.fire('drain', { x: 0 }); // saved every time: BALL SAVED + a ball_saved line
    const sub = g.log.say.at(-1)[1];
    texts.push(sub);
    const spoken = g.log.voice.find(([cue]) => cue === 'ball_saved');
    if (spoken && LINES.ball_saved[spoken[1]] !== sub) texts.push('MISMATCH');
  }
  check('display text is the caption of the spoken line', !texts.includes('MISMATCH'));
  check('no line twice in a row', texts.every((t, i) => i === 0 || t !== texts[i - 1]));
  check('every live line of the pool comes up', new Set(texts).size === LINES.ball_saved.filter(Boolean).length);
  check('a retired line is never shown or spoken', !texts.includes(null) && !g.log.voice.some(([cue, i]) => LINES[cue]?.[i] === null));
}
const retiredCues = [...cuesUsed].filter((cue) => script.vo[cue]?.every((l) => l.unused));
check('no retired voice cue is asked for', retiredCues.length === 0, retiredCues.join(' '));
const missing = [...cuesUsed].filter((cue) => !script.vo[cue]);
check('every voice cue the rules ask for is in script.json', missing.length === 0, missing.join(' '));

console.log(failed ? `RULES FAILED: ${failed}` : 'RULES OK');
process.exit(failed ? 1 : 0);
