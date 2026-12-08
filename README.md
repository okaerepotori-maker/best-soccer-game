# Pitchcraft: Floodlight Cup

[![make.fun · best-soccer-game-20261207-1600](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/okaerepotori-maker/best-soccer-game/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/okaerepotori-maker/best-soccer-game/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)

Original zero-dependency HTML5 Canvas 2D **5v5 Floodlit Cup Soccer** built for [make.fun/bounty/best-soccer-game-20261207-1600](https://make.fun/bounty/best-soccer-game-20261207-1600) using parallel specialist subagents (`soccer-engine-ai`, `soccer-visual-audio`, and `soccer-controls-qa`).

## Features
- **Deterministic 5v5 Simulation (`game/src/engine.js`, `ai.js`, `math.js`, `config.js`)**: Seeded `mulberry32` PRNG, realistic 3D ball kinematics (`x, y, z`, Magnus swerve, turf bounce, cylindrical goalposts/crossbar physics), role-aware AI (`GK` angle bisection & diving parries, non-clumping `DEF`/`MID`/`WING`/`FWD` pressing & off-ball runs), stamina/sprint, and slide-lunge tackles.
- **Floodlit Broadcast Visuals & Procedural Audio (`game/src/render.js`, `audio.js`)**: `1280x720` mowed-turf arena, corner floodlight cones, dynamic crowd & flashing LED perimeter boards, 3D goal depth with rippling nets, active selection/pass-lane/radial shot-charge indicators, match clock & full-time statistics card, and Web Audio API synthesis (whistles, leather kicks, crossbar clangs, saves, and stadium goal roar).
- **Responsive Controls & Deterministic Showcase (`game/src/input.js`, `shots.js`, `main.js`)**: Keyboard + mouse pointer aiming (`WASD`/Arrows Move, `Space`/Left-Click Pass or Tackle, `Shift`/Right-Click Charge Shot, `E` Switch Player, `R` Sprint / Restart when paused, `P` Pause, `M` Mute) plus real-simulation `?shot=cover|play|goal|end` showcase entrypoints.

## Run Locally
Serve `game/` with any static server (or run `node main.ts` with Node 22+ to package `game/` + `screenshots/` + deterministic `dossier.json`).
