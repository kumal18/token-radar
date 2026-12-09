[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/kumal18/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/kumal18/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Launch Radar — token-radar-01 entry

Built for make.fun's [“Build the best token launch radar” bounty](https://make.fun/bounty/token-radar-01).

A launch radar for pre-token protocols, priced by the market's own peer data.

## What it does

From the sealed DefiLlama snapshot (758 protocols, TVL ≥ $5M), the program
finds every protocol that records no token, ranks the strongest 200+ of them
(all 40 watchlist protocols plus early finds down to $10M TVL), and ships a
static dashboard: the ranked board, a per-protocol detail view with the full
model breakdown and a six-step farm plan, filters and sorting, and an
"Already trading" view that shows the traded protocols the model is
calibrated against.

## The model (peer-calibrated-2)

`implied = TVL × category multiple × momentum × seasoning × reach`

- **Category multiple** — the median market-cap / TVL ratio of the *traded*
  protocols in the same DefiLlama category in this snapshot (TVL ≥ $5M, at
  least 3 members; otherwise the board-wide median, and the row says so).
  Clamped to [0.05, 2.5]. This is the market pricing the same kind of
  business today, not a hand-picked constant.
- **Momentum** — the 7-day TVL change clamped to [-50%, +100%], weighted 0.6.
- **Seasoning** — 0.55 for a brand-new protocol rising to 1.0 at 4 years live
  with no token (unknown listing date: 270 days).
- **Reach** — +2% per chain beyond the first, up to +10%.

Factors are rounded to 4 places before multiplying, and the dashboard
recomputes each row from its printed factors to the same dollar. No protocol
name is special-cased anywhere.

Farm plans are generated from each protocol's own record (category, chains,
TVL, age): a category-specific core action sized to the protocol, a weekly
routine, a hold window from its age, and claim/log discipline — every step
with a dollar cost and a time.

## Run it

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22, standard library only, no network. Outputs: `board.json`,
`data.js`, `dashboard/`, `screenshots/`, `dossier.json`. Deterministic: the
same snapshot writes the same bytes.

## Layout

- `main.ts` — the program
- `lib/model.ts` — snapshot parsing, peer calibration, scoring, farm plans
- `dashboard/` — the static page (board, live view, detail drawer)
- `screenshots/` — three captures of the built dashboard (board, detail, filtered)
- `vendor/makefun-board.ts` — the kit's dossier library, carried over as instructed

MIT licensed.
