# Hexstead

A cozy hex-island trading and building game for phones. Settle the isle, trade the harvest, build your way to ten points.

**Play:** https://doughboy3333.github.io/hexstead/

## Install on your phone
- **iPhone (Safari):** open the link → Share button → **Add to Home Screen**.
- **Android (Chrome):** open the link → ⋮ menu → **Install app** / **Add to Home screen**.

The app updates itself: when a new version is pushed here, it loads the next time you open it while online.

## Playing together
1. One phone taps **Host a Game** and gets a 4-letter code.
2. The other phone taps **Join a Game** and enters the code.
3. The host can add computer players (Easy / Medium / Hard), pick the map and points to win, then **Start**.

The host phone runs the game, so keep it open (the screen stays awake during play). Both phones need an internet connection (Wi-Fi or cellular); they connect directly to each other, so you can also play from different places. If a phone drops or reloads, it reconnects automatically and the host's game is saved.

Bluetooth isn't possible: iPhone browsers don't let web apps use Bluetooth.

## Game modes
- 2–4 players: Standard Isle (19 tiles). 5–6 players: Great Isle (30 tiles) with an extra build phase.
- Random islands or preset layouts.
- Options: points to win, friendly bandit.

## Development
Plain HTML/CSS/JS with no build step. `node test/sim.mjs 150` runs 150 computer-only games to check the rules engine.
