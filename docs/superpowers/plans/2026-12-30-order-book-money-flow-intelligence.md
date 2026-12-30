# Order-book and investor-flow intelligence — 2026-12-30

## Scope

Add a read-only analysis layer for the TSETMC per-instrument evidence already collected by `mobile/tsetmc-client.ts`, and show its output in the instrument evidence panel.

## Implemented

- Best bid/ask spread as a percentage of midpoint; crossed books are rejected.
- Bid/ask depth imbalance from normalized order-book levels.
- Individual (حقیقی) and non-individual (غیرحقیقی) net traded volume.
- Average buy/sell size per reported participant count.
- Opposite-direction individual/non-individual flow divergence.
- A clearly labeled arithmetic estimate of individual net traded value (net volume × last/close price); this is not actual cash flow.
- Received-snapshot age warning.
- Source freshness remains `unknown` because the ClientType response has no independent timestamp and quote event time remains unverified.
- Identity mismatch blocks analysis; all outputs retain `tradeSignalAllowed: false`.

## Safety and interpretation

These metrics describe observed volume and displayed order-book depth only. They do not prove institutional intent, smart-money accumulation, executable liquidity, or future price direction. Order-book quantities can be cancelled or changed. The estimated net value is not a true cash-flow measure because group-specific average execution prices are unavailable. No orders are created, edited, or cancelled.

## Validation

- Added `mobile/order-flow.test.ts` for spread, depth imbalance, net volume, divergence, average sizes, estimated value, stale/unknown timestamp policy, crossed-book rejection, and identity mismatch.
- Added the test to the Android build workflow.
- Target app version: 0.7.4 (Android versionCode 26).
- Branch: `prototype/orderbook-moneyflow-2026-12-30`.
- Backup branch: `backup/pre-orderbook-moneyflow-2026-12-30`.
- Base commit: `ea6f654671500f55f60ab6a9629900cd322cf5c7`.
- CI and APK verification: pending at initial commit.
- No merge, release, or change to `main`.
