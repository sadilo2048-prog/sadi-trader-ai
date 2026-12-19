# SADI TRADER AI — Project Brief

## Product goal
Build an Android application that provides evidence-based analysis of Iran's capital markets, with swing-trading research as a primary use case.

## Delivery strategy
1. Prove real market-data connectivity before investing in a full UI.
2. Keep the prototype and all development on `prototype/connectivity`; do not commit development work to `main`.
3. Never silently substitute sample/demo values for live data.
4. Every market observation must carry its source, retrieval timestamp, and freshness/quality status.
5. Produce an installable Android APK only after the data prototype and its tests pass.

## Market coverage
- Tehran Stock Exchange
- Iran Fara Bourse
- Exchange-traded funds
- Other instruments only where a reliable, documented data source is available

## Required reporting
- Pre-market overview
- In-session monitoring during trading hours
- End-of-session summary

## Analysis scope (after data validation)
- Price, volume, value and liquidity
- Buyer/seller strength and money-flow indicators where source data supports them
- Ranked swing-trading setups
- Potential entry/exit zones, staged targets and stop-loss
- Fees, taxes, slippage assumptions and risk disclosures

## Broker boundary
Any Agah integration must be authorized and read-only. No automated order placement, credential collection, CAPTCHA/OTP bypass, or undocumented account access.

## Language and presentation
Persian-first, right-to-left, Solar Hijri dates, Rial/Toman clarity. Visual styling is intentionally deferred until data integrity is demonstrated.

## Non-goals for the first prototype
- Full dashboard or polished visual design
- Automated trading
- Claims of live connectivity without a successful, repeatable test
