# SADI TRADER AI — TSETMC trade evidence bridge

Date: 2026-12-30
Base: `63ba6fc84989e444a529d2f93a3d2954bc439f7e`

## Why this increment exists

The opportunity report counts a base quote as 1/5 while separately listing intraday candles, order book, spread and investor flow as missing. The TSETMC instrument client can retrieve daily history, best limits and client-type volumes, but those fields do not automatically become valid trade evidence.

## Implemented contract

- A matching InsCode is required before evidence can be attributed to the requested instrument.
- A TSETMC quote with a `candidate_unverified` timestamp remains present but unverified.
- Device receive time is never promoted to source time.
- TSETMC daily history is never represented as 1m/5m/15m intraday candles.
- Best-limit depth and spread can be calculated, but remain unverified because this response has no independently validated source timestamp.
- Client-type buy/sell volumes remain unverified without source time; they are not described as cash-flow data.
- One TSETMC response cannot satisfy the independent second-source requirement.
- The adapter therefore returns `WAIT` and never authorizes order execution.

## Tests

Regression tests cover InsCode mismatch, candidate timestamps, missing order book, zero-volume observations, daily-vs-intraday distinction, and the no-trade default.

## Remaining integration gate

This bridge is a truthful evidence classifier, not a live trade feed. The app still needs an independently validated second quote source and validated intraday candle/order-book/flow timestamps before a BUY can be emitted. The manual-only broker boundary is unchanged.
