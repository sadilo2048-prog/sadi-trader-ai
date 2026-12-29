# Opportunity research engine — v0.7.9

## Scope

This engine ranks selected symbols by **relative research priority**. It does not estimate probability of profit and does not issue buy/sell signals. The score is a triage aid for deciding which symbol deserves closer manual inspection.

The engine runs locally on the Android client using the already-loaded MarketWatch snapshot and per-symbol monitoring history. It adds no API key, server dependency, broker login, or order capability.

## Components and weights

| Component | Weight | Input |
|---|---:|---|
| Relative liquidity | 30% | Cross-sectional percentile of positive turnover in the loaded MarketWatch universe |
| Relative activity | 20% | Cross-sectional percentile of positive volume |
| Daily momentum | 20% | Change from current/closing price against yesterday's price, mapped to a bounded 0–100 scale |
| Recent trend | 15% | Change between the latest two saved observations for the same normalized symbol |
| Daily-range risk | 10% | Intraday high-low range relative to current price; larger range lowers this component |
| Data coverage | 5% | Presence of current price, yesterday price, volume, turnover, low/high and instrument code |

Available component weights are renormalized when some inputs are missing. At least three components are required to produce a numeric research-priority score. A missing or ambiguous instrument never receives a numeric score.

## Interpretation

- Score: 0–100 relative research priority, not expected return.
- Rank: ordering among the symbols supplied to the engine.
- Confidence: limited/low/insufficient, based on the share of component weights that could be computed. It is intentionally never labelled high while source freshness is unverified.
- Evidence coverage: total weight represented by available components.
- Reasons: the strongest available component scores.
- Full report: every component, its score and weight, missing trade evidence, and data limitations.

## Safety gates

A research-priority score is separate from a trade-opportunity score. Trade-opportunity scoring remains blocked until independent per-symbol freshness, validated intraday candles, validated order book, spread, and complete supporting evidence are available.

The phone receive time is never treated as source time. An unverified timestamp candidate is not proof of fresh market data. The MarketWatch cross-sectional ranking is relative to the currently loaded snapshot and can change when the universe changes.

No order is created, edited, or cancelled. No broker account credentials or session material are read or stored.

## Validation

The dedicated test suite covers:
- ranking across multiple selected symbols;
- preservation of explicit insufficient and missing states;
- blocking ambiguous instrument identity;
- keeping research priority separate from trade assessment;
- exposing timestamp limitations;
- generating a complete report.

The test is imported by `market-radar.test.ts` so it participates in the existing mobile CI test command.
