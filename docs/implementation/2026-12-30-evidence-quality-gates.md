# SADI TRADER AI — Evidence quality gates and scoring separation

Date: 2026-12-30
Status: implementation plan; no runtime behavior changed in this commit
Base: `prototype/market-intelligence-unified-sources-2026-12-29`
Working branch: `prototype/evidence-quality-gates-2026-12-30`

## Why this is the next step

The 0.8.0 diagnostics show that TSE and TSETMC can return valid, non-empty payloads while symbol-level source timestamps remain unverified. The current opportunity engine can therefore rank a small universe, but its rank must not be interpreted as a trade-ready signal. The next implementation step is to make evidence quality a hard, independently visible gate rather than allowing a complete-looking payload to imply fresh data.

## Scope for the next code change

1. **Preserve separate clocks**
   - Keep source event/publication time, market date, device receipt time, and server receipt time in separate fields.
   - Never infer source time from HTTP response time, device receipt time, or a date-only value.
   - Keep raw source timestamp text and parsing outcome for auditability.

2. **Normalize freshness states**
   - Use explicit states: `live_verified`, `recent_unverified`, `last_session`, `stale`, `invalid`, `conflicting`, and `unavailable`.
   - A source may be called live only when its own symbol-level timestamp is valid and the exchange session is independently confirmed open.
   - When the market is closed, label prices as last-session observations and suppress live momentum/flow alerts.

3. **Separate attractiveness from readiness**
   - Preserve the existing relative research-priority rank as a discovery aid.
   - Add a distinct readiness result: `eligible_for_review`, `blocked_by_freshness`, `blocked_by_coverage`, `blocked_by_conflict`, or `not_evaluable`.
   - Do not turn missing evidence into a neutral 50/100 score.
   - Do not calculate a trade-readiness score until required evidence domains and formulas are explicitly validated.

4. **Per-symbol coverage contract**
   - Every selected symbol receives the same checklist.
   - Report available, missing, stale, invalid, conflicting, and not-yet-integrated domains separately.
   - A successful source response is not evidence that every symbol has usable data.
   - TSE/TSETMC comparisons without a shared verified timestamp remain consistency observations, not proof of freshness.

5. **Offline assistant boundary**
   - Give Qwen only the deterministic evidence payload and its explicit limitations.
   - Require the narrative to distinguish observed facts, derived metrics, and hypotheses.
   - The assistant must not invent missing values, catalysts, source timestamps, or probabilities.
   - Preserve the deterministic report when inference is unavailable or fails.

## Tests required before runtime implementation is accepted

- Fresh valid symbol timestamp + confirmed open session => live-verified state.
- Valid timestamp + closed session => last-session state, never live.
- Missing date, time-only, malformed, future, stale, and timezone-edge timestamps => correct non-live state.
- Device receipt time must never upgrade source freshness.
- TSE/TSETMC matching values with no shared verified timestamp must not become independently verified.
- Missing order book/history/Codal/peer/macro evidence must remain missing or not-evaluable, not neutral.
- A high research-priority rank with stale data must remain blocked for trade readiness.
- A small watchlist universe must not be described as a market-wide best opportunity.
- Offline inference failure must leave the deterministic report available.
- Read-only Agah behavior remains unchanged; no order placement, edit, or cancellation.

## Acceptance criteria

- No live claim without valid symbol-level source time and confirmed active session.
- Research priority and trade readiness are visibly separate.
- Each symbol reports freshness and coverage independently.
- All score inputs have explicit provenance and validation state.
- No missing factor is silently replaced with a neutral value.
- Unit tests and the Android build workflow pass.
- On-device tests confirm the source timestamp semantics; CI success alone is insufficient.
- Main, release, and reference branches remain untouched.
- No broker order operation is added.

## Implementation boundary

This document records the next implementation slice only. It does not claim that the above behavior has been implemented. Runtime code should be changed in a follow-up commit on this branch after the current source adapters and opportunity-engine contracts are inspected together.