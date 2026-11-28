# ColorSiege

Hybrid casual arcade — real-time color-unblock grid (5×4) + tower defense wall. One-tap controls, zero text mid-run.

## Play
**https://retr0dud3.github.io/colorsiege/** (mobile portrait, 9:16)

- Tap a free (glowing) soldier in the grid to deploy it to a wall slot — it auto-fires only at same-color enemies
- 3 same-color soldiers in slots → Super Bomb clears that color
- Ulti shockwave (Space or tap the bar), stages, bosses every stage, global leaderboard (Firebase)
- Daily seeded run, upgrades, cosmetics, achievements

## Stack
Vanilla JS + HTML5 Canvas + Web Audio API, split into `js/` modules (config/audio/entities/grid/mobile/save/leaderboard/game). Capacitor wrapper for Android/iOS builds.
