// The starter table's rules: score, three balls, ball save, bonus, tilt, and two small goals
// (knock down the drop bank, light the three top lanes). No rendering and no sound in here:
// the rules ask for them through `out`, so they also run headless in tools/starter_check.mjs.
//
// The physics (src/sim.js) reports what the ball did as events, for example
// { type: 'bumper', id: 1 } or { type: 'drain' }. main.js hands every event to handle().

const BALLS = 3;
const BALL_SAVE = 8; // seconds of ball save after each launch
const NEXT_BALL_DELAY = 1.6; // seconds between a drain and the next ball

// out: { say(main, sub, seconds), sfx(name), gameOver(score) -> true when it is a new high score }
export function createRules(sim, out) {
  const S = {
    phase: 'attract', // 'attract' | 'play' | 'over'
    score: 0,
    ball: 0,
    bonus: 0, // collected during the ball, paid at its end
    bonusX: 1, // bonus multiplier, raised by the drop bank
    lanes: [false, false, false], // lit top lanes
    standups: [false, false],
    saveLeft: 0, // ball save seconds left
    saveArmed: false, // the save starts when the ball leaves the plunger lane
    tilt: 0, // nudge warnings; they wear off
    tilted: false,
    nextBall: 0, // countdown to the next ball, 0 = none waiting
    dropReset: 0, // countdown to raising the drop bank again
  };

  function add(points, bonus = 0) {
    if (S.tilted) return;
    S.score += points;
    S.bonus += bonus;
  }

  function startGame() {
    Object.assign(S, { phase: 'play', score: 0, ball: 0, lanes: [false, false, false], standups: [false, false] });
    sim.resetDrops();
    newBall();
  }

  function newBall() {
    S.ball++;
    Object.assign(S, { bonus: 0, bonusX: 1, saveLeft: 0, saveArmed: true, tilt: 0, tilted: false, nextBall: 0 });
    sim.state.flippersEnabled = true;
    sim.spawnBall();
    out.say(`BALL ${S.ball}`, 'HOLD SPACE, LET GO TO LAUNCH', 2);
  }

  function endOfBall() {
    const paid = S.tilted ? 0 : S.bonus * S.bonusX;
    S.score += paid;
    out.say(S.tilted ? 'TILT' : `BONUS ${paid.toLocaleString('en-US')}`, S.tilted ? 'NO BONUS' : `${S.bonus.toLocaleString('en-US')} X ${S.bonusX}`, 2);
    out.sfx('drain');
    if (S.ball >= BALLS) {
      S.phase = 'over';
      const best = out.gameOver(S.score);
      out.say('GAME OVER', best ? 'NEW HIGH SCORE!' : `SCORE ${S.score.toLocaleString('en-US')}`, 4);
      out.sfx('gameOver');
    } else S.nextBall = NEXT_BALL_DELAY;
  }

  // the left and right flipper buttons move the lit top lanes, so the player can steer the gap
  function rotateLanes(dir) {
    const l = S.lanes;
    S.lanes = dir > 0 ? [l[2], l[0], l[1]] : [l[1], l[2], l[0]];
  }

  function handle(ev) {
    if (S.phase !== 'play') return;
    switch (ev.type) {
      case 'flipUp':
        rotateLanes(ev.side === 'right' ? 1 : -1);
        return;
      case 'laneExit':
        if (S.saveArmed) {
          S.saveLeft = BALL_SAVE;
          S.saveArmed = false;
        }
        return;
      case 'sling':
        add(10);
        out.sfx('sling');
        return;
      case 'bumper':
        add(100, 20);
        out.sfx('bumper');
        return;
      case 'drop':
        add(500, 100);
        out.sfx('drop', ev.id);
        if (sim.drops.every((d) => d.down)) {
          S.bonusX = Math.min(5, S.bonusX + 1);
          add(5000);
          out.say('BANK DOWN', `BONUS X${S.bonusX}`, 2);
          out.sfx('bank');
          S.dropReset = 1;
        }
        return;
      case 'lane':
        if (!S.lanes[ev.id]) {
          S.lanes[ev.id] = true;
          add(1000, 200);
          out.sfx('lane');
        } else add(100);
        if (S.lanes.every(Boolean)) {
          add(10000);
          S.lanes = [false, false, false];
          out.say('LANES COMPLETE', '10,000', 2);
          out.sfx('jackpot');
        }
        return;
      case 'standup':
        S.standups[ev.id] = true;
        add(250, 50);
        out.sfx('target');
        if (S.standups.every(Boolean)) {
          S.standups = [false, false];
          add(2500);
          out.say('TARGETS', '2,500', 1.5);
        }
        return;
      case 'inlane':
        add(100);
        return;
      case 'outlane':
        add(500);
        out.sfx('outlane');
        return;
      case 'drain':
        // sim.js has already taken the ball off the table
        if (sim.balls.length) return; // more balls in play (not on this table, but cheap to handle)
        if (S.saveLeft > 0 && !S.tilted) {
          out.say('BALL SAVED', '', 1.5);
          out.sfx('ballSave');
          S.saveArmed = true;
          sim.spawnBall();
          return;
        }
        endOfBall();
        return;
    }
  }

  // Nudging pushes the ball; too much of it in a short time tilts the game (flippers off, no bonus).
  function nudge(dir) {
    if (S.phase !== 'play' || S.tilted) return;
    sim.nudge(dir * 1.2, 1.5);
    out.sfx('nudge');
    S.tilt += 1;
    if (S.tilt >= 3) {
      S.tilted = true;
      sim.state.flippersEnabled = false;
      out.say('TILT', '', 3);
      out.sfx('tilt');
    } else if (S.tilt >= 2) out.say('DANGER', '', 1);
  }

  function update(dt) {
    S.tilt = Math.max(0, S.tilt - dt / 3);
    if (S.saveLeft > 0) S.saveLeft = Math.max(0, S.saveLeft - dt);
    if (S.dropReset > 0 && (S.dropReset -= dt) <= 0) sim.resetDrops();
    if (S.nextBall > 0 && (S.nextBall -= dt) <= 0) newBall();
    // a ball that rolled back into the plunger lane during play is fired out again by itself
    const waiting = sim.ballOnPlunger();
    if (waiting?.auto && S.phase === 'play') {
      waiting.auto = false;
      sim.plunge(0.5);
    }
  }

  // the line under the score on the display
  function status() {
    if (S.tilted) return 'TILT';
    if (S.saveLeft > 0) return `BALL SAVE ${Math.ceil(S.saveLeft)}s`;
    const lanes = S.lanes.map((on) => (on ? 'O' : '-')).join(' ');
    return `LANES ${lanes}   BANK ${sim.drops.filter((d) => d.down).length}/${sim.drops.length}`;
  }

  return { state: S, startGame, handle, nudge, update, status, BALLS };
}
