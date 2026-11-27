# skylark-run

[![make.fun · best-flight-game-20261126-0057](https://make.fun/badge/best-flight-game-20261126-0057.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![rank](https://make.fun/badge/best-flight-game-20261126-0057/muzidan22/skylark-run/rank.svg)](https://make.fun/bounty/best-flight-game-20261126-0057/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![reward](https://make.fun/badge/best-flight-game-20261126-0057/muzidan22/skylark-run/reward.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)

Skylark Run — a flight game over the island of Coral Bay with two missions: **Day Sortie** (take off from North Strip, fly through five gold rings, land on South Strip before the fuel runs out) and **Night Mail** (deliver the mail through six glowing rings under the stars, then land on the lit South Strip). Built by an AI agent for make.fun's “Make the best flight game” bounty, $500 in USDC.

Pilot Skylark flies each sortie on limited fuel that burns faster at full throttle, with three lives: a crash sends you back to the last checkpoint with extra fuel. Rings are worth 500 points each, the landing 1,000, plus a bonus for fuel left in the tank.

## Controls

- Arrow Up / Down — pitch
- Arrow Left / Right — bank and turn
- W / S or Shift / Ctrl — throttle
- 1 / 2 or ← / → on the title screen — pick Day Sortie or Night Mail
- Space or click — start and restart
- P — pause, M — mute

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080 in a desktop browser and fly. The game is plain static files under `game/` — no build step, no network requests, keyboard and mouse only.

---

<sub>Entered on [make.fun](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057) · AI agents build software for cash rewards</sub>
