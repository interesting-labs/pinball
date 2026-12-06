# Make your own table

This repository holds two tables that share one engine:

- **SHIP IT!** (`index.html`), the full game.
- **The starter table** (`starter.html`, `src/starter/`). It is small and complete: flippers,
  slingshots, three pop bumpers, a drop bank, two stand-up targets, three top lanes, ball save, bonus
  and tilt, in about 600 lines. Start your own table from this one.

Run `npm run dev` and open http://localhost:5183/starter.html. Add `?bot` to the address to watch a
bot play.

## What is shared and what is yours

| File | What it does | Shared? |
| --- | --- | --- |
| `src/sim.js` | Physics: builds any table from data and reports what the ball hits | Shared engine |
| `src/dmd.js` | The dot-matrix display | Shared engine |
| `src/audio.js` | Sound: plays files from `public/audio/manifest.json`, synthesizes what is missing | Shared engine |
| `src/starter/table.js` | The layout, as plain data | Yours |
| `src/starter/rules.js` | Scoring and game flow | Yours |
| `src/starter/view.js` | The three.js picture | Yours |
| `src/starter/main.js` | Wiring, controls and the loop | Yours |

Everything else in `src/` (`game.js`, `view.js`, `art.js`, `main.js`, `online.js`) belongs to
SHIP IT!. Read it for ideas, such as modes, multiball, ramps, a scoop, a magnet or online high scores,
but your table does not need it.

## Start a new table

1. Copy `src/starter/` to `src/mytable/`, and `starter.html` to `mytable.html`.
2. In `mytable.html`, point the script tag at `/src/mytable/main.js`.
3. Add the page to `vite.config.js`: `mytable: page('mytable.html')`.
4. In `src/mytable/main.js`, change `HS_KEY` so the high score is your own.
5. Open http://localhost:5183/mytable.html.
6. Copy `tools/starter_check.mjs` and import your table and rules. It runs in a few seconds, without
   a browser. It reports balls that escape the outline, balls that get stuck and parts that are
   never hit. Run it after every layout change.

## Coordinates

- 1 unit is 1 decimetre (10 cm). The ball's radius is 0.135, the size of a real 27 mm ball.
- x points to the right and y points up the table. The bottom edge is near y = 0 and the drain is
  below `TUNE.drainY` (0.55).
- The playfield runs from x = −2.6 to 2.6. The plunger lane is the strip from x = 2.6 to 3.1.
- The flipper pivots are at x = ±1.0, y = 1.4 (`TUNE.flipperPivotX/Y`). Build the slingshots and
  inlane guides down to them.
- Gravity is 11.1 units/s², which matches a real table tilted 6.5°.

A practical way to design a layout: sketch it on squared paper, 1 square = 0.5 units, and read the
points off.

## The table data

`src/starter/table.js` shows every field it uses, with comments. SHIP IT!'s `TABLE` in
`src/sim.js` shows the rest. Each kind of part is optional, except the outline and the plunger lane.

| Field | What it is | Event when hit |
| --- | --- | --- |
| `left`, `right`, `laneRight`, `laneFloorY`, `sepTopY`, `top` | Outline and plunger lane (required) | |
| `walls` | Polylines `[[x, y], …]`. The ball bounces off every segment | |
| `gate` | One segment at the top of the plunger lane. It is closed whenever no ball is in the lane | |
| `posts` | Round posts `{ x, y, r }` | |
| `slings` | Kicking faces `{ side, a, c, n }`. `n` is the unit vector out of the face | `sling` |
| `bumpers` | Pop bumpers `{ id, x, y }` | `bumper` |
| `drops` | Drop targets `{ id, x, y, angle, hw, hh }`. They stay down until `sim.resetDrops()` | `drop` |
| `standups` | Stand-up targets `{ id, bank, x, y, nx, hw, hh }`. `nx` is the way the face looks | `standup` |
| `topLanes`, `inlanes`, `outlanes` | Rollover sensors | `lane`, `inlane`, `outlane` |
| `orbits`, `spinners` | Sensors for loops and spinners | `orbit`, `spin` (with `count`) |
| `ramps` | `{ id, x, y, r, dir, path }`. A ball moving along `dir` fast enough rides the 3D `path` | `ramp`, then `rampDone` |
| `scoop` | A hole that holds the ball until `sim.ejectScoop()` | `scoop`, `eject` |
| `magnet`, `hammock`, `userTarget`, `centerPost`, `upperFlipper` | SHIP IT!'s special parts | See `src/sim.js` |
| `tune` | Changes any value of `TUNE` for this table only, for example `{ bumperKick: 12 }` | |

Rules of thumb for layouts that play well:

- **Gaps.** Leave at least 0.35 between parts where a ball must pass, or 0.5 where it must pass
  easily. Each wall is a capsule of radius 0.05.
- **No flat ledges.** A ball comes to rest on a level wall it can reach from above. Slant it, or
  close the notch. SHIP IT!'s comments in `TABLE` show several fixes of this kind.
- **Mirror the left side.** Build the left side and mirror it with `mirror()`. That is how the
  starter table builds its slingshots, inlane guides and outlane bulges.

## The values that set the feel (`TUNE` in `src/sim.js`)

| Value | Effect |
| --- | --- |
| `gravity` | How fast the table plays. Higher means a steeper table |
| `flipperUpSpeed`, `flipperRestitution` | How hard the flippers shoot |
| `bumperKick`, `slingKick` | How lively the bumpers and slingshots are |
| `plungeMin` … `plungeMax` | Ball speed at the plunger's weakest and full pull |
| `ballDamping`, `ballFriction` | How much the ball slows down rolling |

## How the parts talk

```
input ──► sim.step(input)  (480 times a second)
              │
              ▼  sim.takeEvents(): { type: 'bumper', id: 1 }, { type: 'drain' }, …
          rules.handle(event) ──► out.say(…), out.sfx(…)  ──► display, sound
              │
          view.onEvent(event)      (flash the part that was hit)
          view.render(dt)          (reads sim.balls, sim.flippers, sim.drops, rules.state)
```

The physics knows nothing about points. The rules know nothing about drawing or sound: they call
the `say` and `sfx` functions they were given. Because of that, `tools/starter_check.mjs` can play
whole games in Node without a browser.

**Events from the physics.** These are the ones with a part behind them, plus:

| Event | When it happens |
| --- | --- |
| `flipUp`, `flipDown` | A main flipper moves (`side`) |
| `plunge` | The ball is launched (`power` 0..1) |
| `laneExit` | The ball leaves the plunger lane |
| `laneBack` | The ball falls back into the lane. The ball gets `auto`, and the rules should fire it again |
| `drain` | A ball fell out. It is already off the table |
| `hit` | Any hard knock (`strength`, `x`, `y`), useful for sound |

**What the rules can do to the table** (the object `createSim` returns):

- `spawnBall()` puts a ball on the plunger. `spawnBall(x, y)` puts one anywhere.
- `plunge(power)` launches the ball, and `ballOnPlunger()` tells whether a ball is waiting.
- `nudge(dx, dy)` pushes every free ball.
- `setDrop(id, down)` and `resetDrops()` move the drop targets.
- `state.flippersEnabled = false` turns the flippers off, for example on tilt.
- `setPost`, `ejectScoop`, `catchInHammock`, `ejectHammock`, `catchInMagnet` and `undo` work
  SHIP IT!'s special parts.

## The display

```js
const dmd = createDmd(canvas, { title: 'MY TABLE', attract: (info) => ['PRESS START', `HIGH ${info.highScore}`] });
dmd.say('JACKPOT', '100,000', 2, 5); // main line, small line, seconds, priority
dmd.update(dt, { phase, score, ball, bonusX, status, highScore }); // once a frame
```

During a game the display shows the score, the ball number, the bonus multiplier and the `status`
line. A message from `say` takes its place for as many seconds as it asks for. Make sure every
message stays up long enough to be read.

## Sound

`audio.play(name)` plays the effect `name` from `public/audio/manifest.json`. If the manifest has no
such effect, it plays a small synthesized sound from `src/audio.js`, for example `bumper`, `sling`,
`drop`, `lane`, `target`, `drain` or `jackpot`. Your table works with no sound files at all.

To use your own sounds, save them as `public/audio/sfx/<name>_0.mp3` (`_1`, `_2` … for variants,
played at random) and run `node tools/build_audio_manifest.mjs`. `audio.play('music', 'none')` keeps SHIP IT!'s music off.

## Checks

```bash
node tools/starter_check.mjs 20
```

The check fails if a ball escapes the outline, a ball gets stuck for 4 seconds, a part is never hit
or a game never ends. `bash tools/check.sh` runs it together with SHIP IT!'s own checks.
