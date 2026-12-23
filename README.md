# VOLCANO GP — 12 karts, 3 laps, 14 crates, 3 drift tiers

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/robiyal/best-kart-racer-game-20261222-1600-entry/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/robiyal/best-kart-racer-game-20261222-1600-entry/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

A kart racer on a volcanic sunset circuit under an ash front. Twelve karts on the
grid, three laps to the finish gantry, fourteen item crates in three rows, and an
ash zone on the far straight where grip drops 18% and drifting pays double.

## Play

Open `game/index.html` in a desktop browser (static files, fully offline), or serve
the folder:

```sh
node serve.ts        # http://localhost:8080
```

- **WASD / arrow keys** — drive and steer (mouse position also steers)
- **Hold Shift while steering** — drift: the kart slides sideways, wheel sparks
  climb **3 tiers** (blue → orange → gold), and releasing fires a mini-turbo
  sized by the tier reached (0.7s / 1.3s / 2.0s)
- **Click / Space** — use the held item
- **Enter / click** — start from the title; **R** — race again

## Systems (all numbers on the HUD are live race state)

- **12 karts**: you (#7, red) against 11 AI rivals; #3 blue and #5 purple-pink are
  the fastest. Position P1–P12 and the gaps ahead/behind are computed from total
  race progress every frame.
- **3 laps** from a standing grid start behind the START/FINISH gantry, with a
  3-2-1 countdown, lap banners, best-lap timing and a finish you can cross first.
- **14 item crates** in three rows. Drive through one to roll an item, weighted by
  position (further back, more TURBO): **TURBO** boost, **MAGMA** slows the rival
  ahead, **SHIELD** blocks bumps and magma for six seconds. Crates respawn.
- **3 drift tiers**: hold Shift in a fast corner to slide; sparks turn blue,
  orange, then gold the longer you hold it, drift points scale with the tier,
  and letting go pays a mini-turbo. Scrubbing too slow ends the drift unpaid.
- **Ash zone**: on the ash-covered straight grip is −18% (steering bites less) and
  drift points accrue at double rate. Drift score, speed in KM/H, race clock and
  the minimap dots are all simulated, never staged.
- Win screen with trophy and confetti at the gantry; loss screen shows the rival
  already across the line. Both carry final position, time, best lap, drift total.

## Structure

- `main.ts` — entrypoint: copies `game/` + `screenshots/` to `/output` and writes
  `dossier.json` with the vendored make.fun library.
- `game/index.html` — the game page (import map to the vendored Three.js build).
- `game/src/scene.js` — procedural volcanic circuit: spline track, gantry,
  grandstand, pit lane, item crates, ash front, volumetric kart builder.
- `game/src/game.js` — race simulation, AI, items, live HUD, camera, audio synth.
- `game/vendor/` — Three.js (MIT), minified builds, vendored for offline play.
- `screenshots/` — four real renders: title, item duel, win, loss.
- `serve.ts` — tiny local static server for play-testing.

Everything is procedural: no external assets, fonts, sounds or network requests.
