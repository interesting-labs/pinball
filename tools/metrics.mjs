// Plays the real rules with a simple bot, without a browser, and prints
// numbers that say how a game goes: ball times, scores, how often each
// feature is reached, which callouts fire. Usage: node tools/metrics.mjs [games]
import RAPIER from '@dimforge/rapier2d-compat';
import { createSim, DT, TUNE } from '../src/sim.js';
import { createGame } from '../src/game.js';

await RAPIER.init();
const games = Number(process.argv[2]) || 12;
let seed = 99;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
Math.random = rnd; // repeatable runs

const count = {};
const bump = (k, n = 1) => (count[k] = (count[k] || 0) + n);
const scores = [];
const ballTimes = [];
const apps = [];
const users = [];
const ranks = {};
let crashes = 0;
let finales = 0; // games in which the finale (YESBOT DELETED EVERYTHING) started
const spent = [];
const from = []; // per game: where the points came from (event type, or 'later' = timers, pots and the bonus count)
const maxX = [];
const lowValue = [];
const reviews = [];

for (let gI = 0; gI < games; gI++) {
  const sim = createSim(RAPIER);
  const game = createGame(sim, {
    say: (main) => bump(`say:${main.replace(/[0-9,]+/g, '#')}`),
    sfx: () => {},
    voice: (cue) => (bump(`voice:${cue}`), true),
    show: (name) => bump(`show:${name}`),
    gameOver: () => false,
  });
  const S = game.state;
  const input = { left: false, right: false };
  let aim = rnd();
  let ballClock = 0;
  let lastBall = 1;
  let wizardSeen = false;
  const src = {};
  from.push(src);
  game.startGame();
  try {
    for (let i = 0; i < 480 * 900 && S.phase !== 'attract'; i++) {
      if (sim.ballOnPlunger() && !sim.ballOnPlunger().auto) sim.plunge(rnd());
      input.left = input.right = false;
      if (i % 240 === 0) aim = rnd();
      for (const b of sim.balls) {
        if (b.held) continue;
        const p = b.body.translation();
        const v = b.body.linvel();
        const near = p.y < 1.95 && p.y > 0.9 && v.y < 3;
        const reach = 0.25 + aim * 0.7;
        if (near && p.x < 0.05 && p.x > -reach) input.left = true;
        if (near && p.x > -0.05 && p.x < reach) input.right = true;
      }
      sim.step(input);
      for (const ev of sim.takeEvents()) {
        if (!['hit', 'flipUp', 'flipDown'].includes(ev.type)) bump(`ev:${ev.type}${ev.type.startsWith('ramp') ? `:${ev.id ? 'launch' : 'publish'}` : ev.bank ? `:${ev.bank}` : ''}`);
        const got = game.handle(ev);
        if (got) src[ev.type] = (src[ev.type] || 0) + got;
      }
      if (i % 8 === 0) {
        const before = S.score;
        game.update(DT * 8);
        if (S.score !== before) src.later = (src.later || 0) + S.score - before;
      }
      if (S.friday) bump('fridaySeconds', DT);
      if (S.help.lit) bump('helpOfferSeconds', DT);
      if (S.saturation.value < 1) bump('appValueBelow100Seconds', DT);
      if (S.saturation.value <= 0.4) bump('appValueAtFloorSeconds', DT);
      if (S.multMax) bump('multiplierAtMaxSeconds', DT);
      if (S.guide) bump(`headlineSeconds:${S.guide.kind}`, DT);
      if (S.phase === 'play') ballClock += DT;
      if (S.ball !== lastBall) {
        ballTimes.push(ballClock);
        ballClock = 0;
        lastBall = S.ball;
      }
      if (S.mode?.wizard) wizardSeen = true;
      if (S.signupLit) bump('signupLitSeconds', DT);
      if (S.mode) bump(`modeSeconds:${S.mode.id}`, DT);
      if (S.multiball) bump('multiballSeconds', DT);
      if (S.overnight > 0) bump('overnightSeconds', DT);
      if (S.userLit) bump('visitorSeconds', DT);
      if (S.post > 0) bump('autosavePostSeconds', DT);
      if (S.chain.count >= 2) bump('chainSeconds', DT);
      if (S.again > 0) bump('doublePaySeconds', DT);
      if (S.takeover) bump('takeoverSeconds', DT);
      if (S.rush) bump('rushSeconds', DT);
      if (S.userLit && S.userBack) bump('userOnlineSeconds', DT);
      if (S.broken.length) bump('brokenShotSeconds', DT);
      if (S.ultra) bump('ultraSeconds', DT);
      if (S.retry) bump('retryOfferSeconds', DT);
      if (S.tag.hidden > 0) bump('tagHiddenSeconds', DT);
      if (S.choosing?.kind === 'model') bump('modelPickerSeconds', DT);
    }
  } catch (e) {
    crashes++;
    console.log('CRASH', e.stack);
  }
  scores.push(S.score);
  apps.push(S.apps);
  users.push(S.users);
  ranks[S.levelName.split(' (')[0]] = (ranks[S.levelName.split(' (')[0]] || 0) + 1;
  for (const k of ['nights', 'visitorsLost', 'better', 'fixes', 'accepts', 'nags', 'modesWon', 'modesFailed', 'wizards', 'signups', 'kept', 'churned', 'upgrades', 'unread', 'undoFails', 'facts', 'databases', 'chains', 'chainSteps', 'bestChain', 'postSaves', 'listItems', 'lists',
    'fridays', 'helpOffers', 'helped', 'helpIgnored', 'watched', 'rewrites', 'found', 'broke', 'repairs', 'brokenHits', 'takeovers', 'takeoverUndos', 'takeoverRides', 'takeoverLost', 'rushes', 'keptTicks', 'scared', 'paid',
    'autoModes', 'autoFinales', 'retries', 'retryWins', 'lostBallWins', 'autoTicks', 'ultras', 'tokensOut', 'tokensBought', 'laidOff', 'modelsCheap', 'modelsGood', 'modelsOther', 'crawlers', 'valueFromDownloads', 'boycotts', 'tagHidden', 'tagWorn', 'tagFound', 'news', 'bumpers', 'crossShips', 'hallucinations']) bump(`stat:${k}`, S.stats[k]);
  bump('stat:modesStarted', S.stats.modesWon + S.stats.modesFailed);
  bump('stat:mumCalls', S.gags.mumVisits);
  if (wizardSeen) finales++;
  reviews.push(S.reviews);
  spent.push(S.spent);
  maxX.push(S.stats.maxX);
  lowValue.push(S.stats.lowestValue);
  src.total = S.score;
}

const avg = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
scores.sort((a, b) => a - b);
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const round = Object.fromEntries(Object.entries(count).map(([k, v]) => [k, Math.round(v * 10) / 10]).sort());
console.log(JSON.stringify({
  games, crashes,
  note: 'The bot only flips when a ball is over a flipper; a human aims, so treat rates as a floor.',
  avgBallSeconds: +avg(ballTimes).toFixed(1),
  scoreMedian: scores[Math.floor(scores.length / 2)], scoreMin: scores[0], scoreMax: scores[scores.length - 1],
  scoresInMillions: scores.map((x) => +(x / 1e6).toFixed(1)),
  theRunningJoke: { note: 'apps shipped should race up, users should stay near zero', appsMedian: med(apps), appsMax: Math.max(...apps), usersMedian: med(users), usersMax: Math.max(...users), gamesWithAUser: users.filter(Boolean).length, reviewsMedian: med(reviews), finalRanks: ranks },
  goals: { note: 'the finale needs 3 different modes started (one more each time it is played); the Prompt Box is lit whenever no mode runs, and left alone for 20 s YESBOT starts one by itself (stat:autoModes); a failed mode can be restarted for 10 s (stat:retries), a mode with progress still pays when the ball is lost (stat:lostBallWins); multiball is ULTRA MODE with a token meter (stat:ultras, stat:tokensOut); users have to be shown the sign-up page, caught, and caught again while they are online (20 s, every shot pays, a lost ball scares them off) to stay and start the rush (+2 on the multiplier); YESBOT takes over on every other YES TO ALL (not before ball 2 or a won mode); SHIP ON FRIDAY is never taken by the bot', gamesWithTheFinale: finales, plansSpentMedian: med(spent) },
  scoring: { note: 'bumpers are DOWNLOADS now (8,000 rising to 20,000 a hit on a ball, every 10th is A USER? worth 50,000; under 75% APP VALUE each hit buys 1% back): watch shareOfPointsBySource.bumper. A mode with progress pays half its share when the ball is lost (that is the drain share). One additive multiplier (rank + 0.25 per user + 2 in a rush + 2 in the finale), capped at X8; ramps and orbits pay less for every app nobody uses (APP VALUE, floor 40%) until a user is caught',
    highestMultiplierSeen: Math.max(...maxX), medianLowestAppValuePercent: med(lowValue),
    shareOfPointsBySource: Object.fromEntries(Object.entries(from.reduce((acc, g) => { for (const [k, v] of Object.entries(g)) if (k !== 'total') acc[k] = (acc[k] || 0) + v; return acc; }, {})).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, +(v / (scores.reduce((x, y) => x + y, 0) || 1)).toFixed(3)])),
    biggestGame: Object.fromEntries(Object.entries(from.reduce((best, g) => (g.total > (best.total || 0) ? g : best), {})).sort((a, b) => b[1] - a[1])) },
  flipperTune: { up: TUNE.flipperUpSpeed, gravity: TUNE.gravity },
  perGame: Object.fromEntries(Object.entries(round).filter(([k]) => !k.startsWith('say:')).map(([k, v]) => [k, +(v / games).toFixed(2)])),
  displayMessages: Object.fromEntries(Object.entries(round).filter(([k]) => k.startsWith('say:'))),
}, null, 1));
