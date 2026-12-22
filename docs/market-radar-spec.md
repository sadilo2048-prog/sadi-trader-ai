# SADI TRADER AI — Market Radar Specification

Status: approved design; phase 1 snapshot-only implementation is experimental.
Branch: `prototype/intraday-swing-market-radar-2026-12-22`
Version target: 0.6.0 (Android versionCode 21)

## Product goal

Make the Symbols screen a market radar for intraday and multi-day swing trading. The default view should surface symbols attracting unusual market activity, while keeping market attention separate from a genuinely actionable trading opportunity.

The app remains read-only. It must never submit, modify, or automate broker orders.

## Phase 1: available-snapshot attention ranking

The current TSETMC MarketWatch normalization exposes candidate fields for last/close/first/yesterday prices, daily high/low, trade count, volume, and turnover. The compact activity-field mapping is not independently verified, and per-symbol source timestamps, intraday candles, best bid/ask, and order-book depth are not currently available in the normalized snapshot.

The current screen therefore:
- Sorts by a provisional cross-sectional attention score, not by a buy/sell signal.
- Shows rank, score, daily percentage change, and a data-derived reason.
- Supports filters for all symbols, positive activity, gainers, losers, and symbols without confirmed positive activity.
- Preserves ticker-only search.
- Offers intraday and multi-day modes only to communicate the distinct data requirements; neither mode claims a validated strategy signal.
- Explicitly blocks opportunity scoring while required evidence is missing.

### Provisional attention score

For each metric, calculate its cross-sectional percentile among the loaded named symbols, then renormalize weights over available metrics:

| Metric | Weight |
|---|---:|
| Turnover | 40% |
| Volume | 25% |
| Trade count | 20% |
| Absolute daily price change | 15% |

At least two metrics must be present to produce a provisional score. This is only a relative snapshot ranking. It is not a measure of expected return, liquidity quality, or tradability. The activity-field mapping must be independently validated before this ranking is promoted beyond experimental status.

## Phase 2: opportunity scoring after data validation

The intended opportunity score is 0–100:

| Component | Weight |
|---|---:|
| Liquidity and execution quality | 25% |
| Relative volume at the same time of day | 20% |
| Price momentum and structure | 20% |
| Order-flow imbalance and persistence | 15% |
| Tradable range after fees and slippage | 10% |
| Market and sector context | 10% |

Do not calculate or display an opportunity score unless all of the following are available and validated for the exact instrument:
- Verified recent per-symbol source timestamp.
- Intraday OHLCV candles (at least 1, 5, and 15-minute intervals for intraday mode).
- A trustworthy order book with best bid/ask and depth.
- A valid spread estimate.
- Verified field semantics and instrument identity.
- Market session, trading status, and applicable price limits.

For multi-day swing mode, also require reliable adjusted daily history, ATR, support/resistance or range structure, corporate-action handling, and sector/market context.

Missing or stale evidence must produce a blocked/unknown assessment, never a zero score or a fabricated signal.

## Radar groups

The target product layout has these separate groups:
1. Top opportunities — only after Phase 2 gates pass.
2. Highest market attention — Phase 1 provisional ranking.
3. Breakout candidates — resistance break with volume and follow-through confirmation.
4. Pullback candidates — retracement within a validated trend with support evidence.
5. Reversal candidates — change of direction with price and order-flow confirmation.
6. Liquid symbols — execution-quality screen based on spread and depth.
7. Risk / watch-only — stale data, halted instruments, locked queues, wide spreads, abnormal or conflicting observations.

A symbol may appear in more than one group, but a high-attention symbol must not automatically become an opportunity.

## Session-aware behavior

- Pre-open: observe indicative prices/queues only; do not issue confirmed trade opportunities.
- Opening phase: suppress impulsive first observations until minimum evidence and persistence checks pass.
- Continuous session: refresh scores using source timestamps and same-time-of-day baselines.
- Closing phase and after-hours: stop presenting intraday scores as current; preserve the last snapshot with its timestamp and stale/closed status.

Market hours, auction phases, holidays, and price limits must be configurable and validated against current official exchange notices. Do not hardcode a regulatory change based only on a news summary.

## Exclusion and risk gates

Exclude or downgrade halted instruments, stale or conflicting data, ambiguous instrument identity, instruments with insufficient activity, excessive spread, inadequate depth, locked buy/sell queues, and symbols too close to a daily limit to offer a realistic entry/exit. Distinguish demand strength from ability to execute.

## Validation before enabling opportunities

1. Validate each source field and its units against authoritative exchange documentation and independent samples.
2. Verify symbol identity and timestamps per instrument, not only endpoint receipt time or index timestamps.
3. Collect synchronized 1/5/15-minute candles and order-book snapshots during real trading sessions.
4. Build a point-in-time historical dataset; prevent look-ahead and survivorship bias.
5. Backtest with actual fees, taxes, spread, slippage, queue/limit constraints, and realistic fill assumptions.
6. Use walk-forward and out-of-sample periods; report win rate, expectancy, max drawdown, turnover, exposure, and performance by market regime.
7. Run paper trading and compare expected vs. executable fills before any signal is labeled validated.

## Non-negotiable safeguards

- No automatic broker orders.
- No invented prices, timestamps, candles, VWAP, bid/ask, depth, or market status.
- HTTP 200 and successful CI do not prove market-data freshness or trading-signal validity.
- Keep the stable `main` branch untouched. Work only on the approved prototype branch with a backup.
- Do not merge or release without explicit user approval.
