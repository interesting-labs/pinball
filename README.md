# SHIP IT! Pinball

An original web pinball table about vibe coding: a cheerful coder who cannot read code ships app
after app by typing "make it better" and clicking Accept All, while the user count stays stuck near
zero. Built with [three.js](https://threejs.org/) for the picture and
[Rapier](https://rapier.rs/) 2D for the physics, running at 480 Hz.

## Play locally

Requires Node.js 20.19 or newer.

```bash
npm install
npm run dev
```

Then open http://localhost:5183.

| Action | Keys |
| --- | --- |
| Left flipper | Left Shift, Left arrow, Z |
| Right flipper | Right Shift, Right arrow, M, / |
| Plunger, start, accept | Space, Enter, Down arrow |
| Nudge | Up arrow, N |
| Sound on/off | S |
| Pause | P, Esc |

On a phone the table shows touch controls.

## Make your own table

The physics, the display and the sound engine work for any table described as data. A small,
complete example table lives in `src/starter/`: open http://localhost:5183/starter.html. To build
your own table from it, read [docs/MAKE_YOUR_OWN_TABLE.md](docs/MAKE_YOUR_OWN_TABLE.md).

## Project layout

| Path | What it is |
| --- | --- |
| `src/sim.js` | Physics for any table, and SHIP IT!'s table geometry |
| `src/game.js` | Rules, scoring, display text and voice cues |
| `src/view.js` | The three.js scene: playfield art, toys, light shows |
| `src/dmd.js` | The dot-matrix display |
| `src/audio.js` | Sound engine |
| `src/main.js` | Wiring, input, test hook `window.__pin` |
| `src/online.js` | Optional high-score list (only in online builds) |
| `src/starter/` | The starter table: layout, rules, picture and wiring |
| `functions/api/` | Cloudflare Pages Function for the online high scores |
| `server/schema.sql` | Database schema for the online high scores |
| `audio/script.json` | Every voice line, sound effect and music prompt |
| `public/audio/` | The finished audio the game plays |
| `tools/` | Health checks, bot play, screenshots, audio pipeline |
| `promo/` | Scripts that record the promo film |

## Checks

```bash
bash tools/check.sh
```

Runs the physics checks, drives the rules through every mode, lets a bot play twelve games, builds
for production and takes headless screenshots. It prints `CHECK PASSED` or `CHECK FAILED` and writes
its output to `review/`. The screenshots need Playwright's Chromium (`npx playwright install chromium`).

## Online high scores (optional)

The plain `npm run build` produces a fully offline game. The online build adds a shared high-score
list on Cloudflare Pages with a D1 database:

1. Create a D1 database and put its name and id in `wrangler.toml`.
2. Create the tables: `npx wrangler d1 execute <database> --remote --file server/schema.sql`.
3. Set the secrets `ADMIN_KEY` and `VISITOR_SALT` on the Pages project (for local testing, copy
   `.dev.vars.example` to `.dev.vars` and fill in your own values). Always set `VISITOR_SALT`:
   it keeps the daily visitor fingerprints from being reversible.
4. `npm run build:online`, then deploy `dist/` with `wrangler pages deploy dist`.

`npm run preview:online` runs the online build locally. No IP addresses, cookies or e-mail
addresses are stored; see `server/schema.sql`.

Scores are measured in the browser and checked with simple plausibility rules on the server, so a
determined player can still submit a fake score.

## Audio

All voices, sound effects and music were generated with AI tools for this game. The prompts and
lines are in `audio/script.json`.

## Disclaimer

This is a parody. The game mentions real AI products and companies by name for comedic purposes
only. It is not affiliated with, endorsed by or sponsored by any of them, and all trademarks belong
to their owners.

## License

[MIT](LICENSE), covering both the code and the assets in this repository.
