# SADI TRADER AI — Opportunity ranking and review-readiness gates

Date: 2026-12-30
Base: `6327c28d313aa76de518b6bec5025714d2cb7487`
Working branch: `prototype/opportunity-readiness-gates-2026-12-30`
Backup: `backup/pre-opportunity-readiness-gates-2026-12-30`

## Intent

Keep relative research ranking useful for discovering symbols while preventing a high rank or complete-looking MarketWatch row from being interpreted as permission to trade.

## Behavior

- `researchPriorityScore` remains a relative ranking within the selected snapshot universe.
- Each symbol now has a separate `tradeAssessment.readiness` state: `eligible_for_review`, `blocked_by_freshness`, `blocked_by_coverage`, `blocked_by_conflict`, or `not_evaluable`.
- Freshness, coverage, identity uniqueness, and conflict resolution are evaluated independently. All applicable blockers are retained in the report.
- Missing symbols and ambiguous identities receive no research score and remain not evaluable.
- The current MarketWatch adapter only exposes an unverified timestamp candidate. The opportunity engine therefore defaults freshness to `unavailable`; device receipt time and candidate timestamps cannot upgrade it.
- Current default coverage counts a usable quote only when present and keeps intraday candles, validated order book, spread, and order-flow evidence explicitly missing.
- A validated source adapter may pass `readinessEvidence` later. `eligible_for_review` means expert review only, not a buy/sell signal, trade score, or order permission.
- The UI and copied report display readiness independently from research rank.
- The order boundary remains unchanged: the opportunity engine always returns `tradeAssessment.status = blocked` and `score = null`. No broker order operation is introduced.

## Tests

- High relative rank with unavailable or stale source time remains blocked.
- Missing required evidence domains remain blocked even with fresh source time.
- Unresolved conflicts block readiness and retain all blocker reasons.
- Missing symbols remain missing and unscored.
- Complete, fresh, uniquely identified evidence may reach `eligible_for_review`, while the trade score remains null and order status remains blocked.
- CI now compiles and runs the opportunity-engine, opportunity-readiness, and freshness-validation regression suites.

## Limits

This code does not establish that TSETMC/TSE currently publish trustworthy per-symbol timestamps. Until a source adapter independently validates symbol-level time and the exchange session, current symbols remain blocked by freshness. CI cannot replace on-device verification of source semantics or market-session evidence.

## Governance

Only the prototype branch is changed. The backup branch preserves the pre-change base commit. `main`, release/reference branches, broker accounts, and order workflows are untouched.
