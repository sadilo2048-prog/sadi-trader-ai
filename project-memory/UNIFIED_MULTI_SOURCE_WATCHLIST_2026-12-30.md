# Unified multi-source watchlist analysis — 2026-12-30

## Branches
- Base: `prototype/instrument-intelligence-2026-12-30` at `f2b86cdf0f513148f38a1be3e6e81b83c450dcdf`.
- Backup before this integration: `backup/pre-unified-output-on-082-2026-12-30`.
- Work: `prototype/unified-output-integration-0.8.2-2026-12-30`.
- The earlier 0.7.4 experiment is stale and is not the release candidate.

## Why
The latest 0.8.2 branch already contains source freshness gates, cross-source validation, InsCode-based instrument identity, Codal notices, supervisor messages, Agah visible-page capture, and offline inference diagnostics. The Smart Output Manager work existed on a separate PR #16 branch and was not present in the latest #18 branch. This change ports its behavior while preserving the newer evidence-quality gates.

## Implemented in this branch
- Adaptive report profiles: full for 1–3 symbols, compact for 4–10, aggregate for 11+.
- Deterministic batching of offline inference into groups of at most three; each group is isolated so one failure does not fabricate a response or stop later groups.
- Every selected symbol remains represented in compact and aggregate reports.
- Shared limitations are deduplicated; symbol-specific limitations remain visible.
- Missing quote values remain null/unavailable and are not coerced to zero.
- Freshness and readiness fields from `evidence-quality-gates.ts` remain in every batch; the offline prompt explicitly forbids bypassing those gates.
- The unified watchlist component now receives structured Agah portfolio evidence from already captured visible pages and current InsCode instrument evidence, alongside TSETMC MarketOverall and Codal watchlist notices/details.
- Agah is explicitly labelled as user-guided visible-page-only evidence; `completeAccountScan=false`.
- Instrument evidence retains InsCode/ISIN identity status; only a matched identity is labelled verified.
- Report generation compresses repeated Codal detail by output profile while preserving all selected symbols.
- App diagnostic version aligned to app.json version 0.8.2 / Android versionCode 34.

## Safety
- All market/Codal/InsCode sources are public and read-only.
- Agah evidence comes only from user-captured visible pages; no credentials, OTP, cookies, hidden APIs, or CAPTCHA bypass.
- No broker order placement, edit, cancellation, deposit, or withdrawal.
- No timestamp is inferred from device receive time.
- No production branch or main branch is modified. This is a stacked prototype change.

## Verification to run
- Mobile TypeScript check.
- Unified watchlist tests: output thresholds 3/4/10/11, batching 3/3/1, symbol retention, compact/aggregate report size, and preservation of evidence readiness.
- Existing backend, market, Codal, TSETMC, Agah, InsCode, and offline-inference tests.
- Standalone Android APK build and artifact verification.
- Real-device network and visible Agah-page validation remain mandatory before declaring the feature release-ready.
