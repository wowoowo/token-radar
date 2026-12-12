# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/wowoowo/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/wowoowo/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: it reads the sealed DefiLlama snapshot, sets aside protocols whose token
already trades and wrapped/staked/bridged products, and ranks every plausibly pre-token protocol
by **expected launch value** — gross implied value × probability a token arrives — each with
evidence, risks, and a concrete farm plan with capital and time cost.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
# then open out/dashboard/index.html (no network needed)
```

Node 22.18+ (standard library only, no install). Writes `out/board.json`, `out/data.js`,
`out/dashboard/`, `out/screenshots/` and `out/dossier.json`.

## Model

- **Universe.** All 758 snapshot protocols are classified: live-token protocols are set aside,
  wrapped/staked/bridged/CEX products are excluded, and the remaining 198 plausibly pre-token
  protocols are ranked — the full 40-protocol watchlist plus early protocols below the $50M floor
  and above-floor names the house rule excluded (flagged, with a probability haircut, because a
  parent protocol/token may already capture their value).
- **Gross implied value.** A log-linear peer fit, `log(market cap) ~ log(TVL)` with category
  effects shrunk by peer count, over the 128 token-bearing peers. TVL is capture-adjusted first:
  risk-curator TVL counts at 0.25, allocator TVL at 0.4, RWA TVL at 0.5, because that TVL is
  mostly other people's assets, not the protocol's own value base. Small adjustments for chain
  breadth, 7-day TVL momentum and tracked age.
- **P(token in ~24 months).** A stated prior by business type — high for derivatives, DEXs and
  lending; low for risk curators, RWA and CeDeFi, whose value often sits in equity or a parent
  token — adjusted in logit space for scale, growth, age, breadth and single-chain concentration.
- **Ranking.** Expected value = gross × P(token). Both factors are shown separately on the board
  and in every detail view, so a reader who disagrees with either can re-sort by gross, P(token),
  TVL or growth.

## Validation and limitations

The peer fit is measured by deterministic 5-fold cross-validation on the 128 token peers:
median absolute log error **1.24**, **34.4%** of estimates within 2× of actual market cap,
log-space R² **0.173**. That is weak in absolute terms — TVL alone explains only part of market
cap, and a raw mcap/TVL multiple validated worse — so gross values are order-of-magnitude claims
and the dashboard shows a ÷3.5 / ×3.5 band around each one.

One frozen snapshot contains no launch labels, fees, revenue, users or points data, so P(token)
is a documented prior, not a fitted model, and no AUC/Brier score is claimed. "Records no token"
is DefiLlama's record, not proof that no token exists or is planned. Expected value is a ranking
claim, never a promised airdrop; farm plans size positions as test capital that can be left for
months, from one wallet, with explicit exit triggers.

## Layout

- `main.ts` — entrypoint; `lib/model.ts` — classification, peer fit, probability, farm plans
- `dashboard/` — static page (board, filters, sort, detail view, methodology), no network
- `vendor/makefun-board.ts` — make.fun dossier library from the kit, unchanged
- `screenshots/` — board, protocol detail, filtered view

---
<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
