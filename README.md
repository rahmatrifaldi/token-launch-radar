# rahmatrifaldi/token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/rahmatrifaldi/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/rahmatrifaldi/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Launch Radar ranks pre-token DeFi protocols by what their token launch would be worth, from a sealed DefiLlama snapshot (758 protocols, 14 November 2026). It covers all 40 watchlist protocols at $50M+ TVL with no token, plus 160 early pre-token protocols below the floor — 200 rows in all — and sets aside 24 live-token protocols with their market caps shown, never mixed into the ranking.

Implied value is one function of the snapshot's own figures, the same for every protocol: TVL × 0.30, adjusted by seven-day growth (clamped −50% to +100%, weight 0.6), by age with no token (0.55 + 0.45 × min(age, 1460 days) / 1460), and by chain breadth (1 + 0.04 per extra chain, up to five). No protocol name is special-cased. Every row carries a seven-step farm plan with concrete costs and times: the core action, a second action on another chain, and the weekly repeat and the exit all follow the protocol's own category (vault, lending, liquidity, staking, RWA, and the rest), while the opening step, the hold length and the weekly check follow its age, seven-day growth and chain count. The dashboard is a static, offline page: a sortable and filterable board, a detail view for every protocol with its model breakdown and farm plan, and a live-token view.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
```

`main.ts` (Node 22, standard library only, no network at run time) reads the snapshot, writes `out/board.json` (200 rows), `out/data.js`, copies `dashboard/` and `screenshots/` to `out/`, and writes `out/dossier.json` with the vendored make.fun library. Two runs write identical bytes.

---

<sub>Entered on [make.fun](https://make.fun/?ref=b66x0zm8&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
