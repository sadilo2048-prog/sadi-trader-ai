# SADI TRADER AI — Integrated market intelligence 0.7.4

**Date:** 2026-12-30  
**Branch:** `prototype/integrated-intelligence-latest-2026-12-30` (final verification branch will be cut from this state)  
**Baseline:** latest `prototype/sadi-trader-completion-2026-12-27` branch snapshot  
**Backup:** `backup/pre-integrated-work-latest-2026-12-30`

## Scope

Unify the existing on-device market snapshot, TSETMC instrument evidence, Codal disclosures, and user-captured visible Agah pages into one evidence bundle for the local assistant. Keep the system Android-first, free of paid runtime infrastructure, and read-only.

## Implemented

- Added `mobile/market-intelligence-pipeline.ts` with injectable dependencies and deterministic, sequential watchlist collection.
- Fetches a fresh market snapshot first; uses its rows for symbol-to-instrument mapping, not stale UI rows.
- Collects TSETMC quote, order book, daily history and client-type evidence for uniquely mapped symbols.
- Searches Codal and reads the newest HTML disclosure when available; preserves metadata-only and unavailable states.
- Blocks TSETMC requests for ambiguous symbol identities and reports missing instrument codes explicitly.
- Adds progress reporting and a single user-triggered radar action; no background polling or server upload.
- Includes integrated evidence and already-captured Agah portfolio/page evidence in the same local AI analysis.
- Limits integrated history to 20 candles per symbol, Codal search results to 3 letters, and disclosure detail to 4 tables × 12 rows plus 4,000 text characters to control prompt size.
- Improves Agah visible-page scan recovery after empty pages, HTTP errors, load timeouts, and missing extraction responses; adds a progress bar whose percentage measures use of the 25-page cap, not account completeness.
- Tightens navigation deny-list for order/trade/transfer-related routes.
- Aligns app diagnostics version to 0.7.4 and Android versionCode 26.

## Safety and data integrity

- Agah remains visible-page-only and read-only; no credentials, OTPs, cookies, hidden APIs, CAPTCHA bypass, or broker actions.
- No order placement, modification, cancellation, deposit, or withdrawal.
- No synthetic data fallback. Missing, stale, ambiguous, or conflicting values remain unavailable or blocked.
- A received timestamp on the phone is not a source timestamp. TSETMC freshness remains unverified unless independently validated.
- Agah page traversal is capped at 25 pages and cannot be described as a complete account scan.
- No remote server receives personal Agah account evidence; market and disclosure requests are made directly from the phone.

## Verification

- Added `mobile/market-intelligence-pipeline.test.ts` for sequential source collection, watchlist deduplication, symbol-to-code mapping, and ambiguous-identity blocking.
- Added the module and test to both CI and standalone APK workflows.
- Previous verification attempt:
  - Backend tests passed.
  - TypeScript typecheck passed after percentage-width type correction.
  - New integrated-pipeline test initially failed because the ambiguous-symbol fixture supplied duplicate rows only through stale UI data while the implementation correctly preferred the fresh snapshot. The fixture was corrected to model duplicate rows in the fresh snapshot.
- Final CI and APK verification must run against the final branch commit before calling this release verified.
- Real-device Agah field validation, actual network access to TSETMC/Codal, and install test remain pending; synthetic tests do not replace them.

## Approval boundaries

- Keep `main` and reference branches unchanged.
- Keep this work on a prototype branch and preserve the backup branch.
- Draft PR only; no merge or release without explicit approval.
