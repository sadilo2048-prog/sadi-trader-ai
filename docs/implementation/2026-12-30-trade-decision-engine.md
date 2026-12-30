# SADI TRADER AI — Trade Decision Engine

Date: 2026-12-30
Base: 0.8.2 unified final

## Decision contract

The decision engine is allowed to produce a deterministic **BUY / WAIT / AVOID** decision. A research-priority score is never a trade decision.

A BUY decision requires all of the following at once:
- uniquely verified instrument identity;
- at least two independent, fresh price sources with matching ISIN and timestamps within 60 seconds;
- explicit timezone-bearing timestamps and a confirmed open market session;
- candles tied to the same instrument;
- a fresh, verified order book tied to the same instrument;
- fresh, verified buy/sell flow tied to the same instrument;
- a passing multi-horizon trade plan, spread/depth checks, stop, target and positive risk-sized quantity.

Missing, stale, future, malformed or conflicting evidence returns WAIT. Complete but bearish evidence returns AVOID. A BUY includes entry range, stop, targets, quantity and estimated capital at risk.

## Important current limitation

The existing 0.8.2 MarketWatch snapshot does not itself supply independently verified timestamps, two independent same-instrument quotes, full intraday candles, validated order book and validated money flow together. Therefore this engine will correctly return WAIT for the current five-symbol report until those feeds are actually connected and verified. It does not infer those fields from phone receive time, MarketWatch turnover, a cached snapshot or an offline model answer.

## Execution boundary

This is decision support only. No broker order is submitted, edited or cancelled. The user reviews and manually executes any trade.

## Verification

The dedicated tests cover a qualified BUY, stale timestamps, timezone-free timestamps, cross-instrument evidence, closed/unverified session, missing flow, bearish flow and conflicting source prices.


## Additional identity hardening — 2026-12-30

- The deterministic trade decision gate now requires an explicit `instrumentIsin` from the identity adapter and checks it equals the ISIN attached to both price quotes.
- A boolean identity attestation or matching internal instrument ID alone is not sufficient; missing or mismatched instrument-to-ISIN linkage returns WAIT.
- Regression tests cover both absent and mismatched ISIN linkage.
