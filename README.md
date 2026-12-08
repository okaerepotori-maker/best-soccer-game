# Pitchcraft: Floodlight Cup

[![make.fun · best-soccer-game-20261207-1600](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/okaerepotori-maker/best-soccer-game/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/okaerepotori-maker/best-soccer-game/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)

Original zero-dependency HTML5 Canvas 2D **5v5 Floodlit Cup Soccer** built for [make.fun/bounty/best-soccer-game-20261207-1600](https://make.fun/bounty/best-soccer-game-20261207-1600).

## Architecture & Features
- **Deterministic Simulation & 3D Ball Physics (`game/src/engine.js`, `math.js`, `config.js`)**: Seeded `mulberry32` PRNG, 3D ball kinematics (`x, y, z`, Magnus swerve, turf bounce, cylindrical goalposts/crossbar), xG & pass-accuracy telemetry, assist attribution, and goalkeeper dive states.
- **Tactical Depth & 5v5 AI (`game/src/tactics.js`, `ai.js`)**: Live tactical stances (`[1] Balanced`, `[2] High Press`, `[3] Counter`), leading through-balls (`Q`), second-man team press (`F`), role-aware positioning (`GK`, `DEF`, `MID`, `WING`, `FWD`), and stamina management.
- **Modular Broadcast Renderer (`game/src/stadium.js`, `sprites.js`, `hud.js`, `render.js`)**: `1280x720` floodlit arena with mowed checkerboard turf, dugouts, corner flags, reactive scarf-waving crowd & camera flashes, LED boards, 2.5D kitted players (sash & chevron kits, diving goalkeepers), 3D rising ball trails, broadcast scorebug, live commentary, and full-time match report.
- **Procedural Web Audio & Responsive Controls (`game/src/audio.js`, `input.js`, `shots.js`, `main.js`)**: Zero external audio assets; keyboard + mouse aiming (`WASD`/Arrows Move, `Space`/Left-Click Pass or Tackle, `Q` Through-Ball, `Shift`/Right-Click Charge Rising Shot, `F` Team Press, `E` Switch, `R` Sprint, `1/2/3` Stance, `P` Pause, `M` Mute) and deterministic `?shot=cover|play|goal|end` showcase scenes.

## Run Locally
Serve `game/` with any static HTTP server, or run `node main.ts` with Node 22+ to package `game/`, `screenshots/`, and deterministic `dossier.json`.
