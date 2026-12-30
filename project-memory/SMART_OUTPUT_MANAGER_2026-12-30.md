# Smart Output Manager — 2026-12-30

## Goal
Reduce the size of the unified online + offline watchlist output when more than three symbols are selected, without dropping symbols, hiding material limitations, or changing the market ingestion and research-priority scoring engines.

## Implementation
- \`mobile/unified-watchlist.ts\`
  - Adds adaptive profiles: full (1–3 symbols), compact (4–10), aggregate (11+).
  - Moves repeated item limitations into one shared section.
  - Keeps every selected symbol in compact/aggregate reports.
  - Preserves missing values as unavailable; does not coerce null to zero.
  - Keeps source freshness caveats, per-symbol match status, priority/rank, coverage/confidence, trade-block status, and activity fields.
  - Uses a smaller evidence shape for aggregate mode.
- \`mobile/UnifiedWatchlistIntelligence.tsx\`
  - Sends offline inference in batches of at most three symbols.
  - Uses the total watchlist size to select the evidence profile for each batch.
  - Requests concise per-symbol findings and one comparison sentence per batch.
  - Records a visible per-batch failure instead of fabricating an answer; other batches continue.
- \`mobile/unified-watchlist.test.ts\`
  - Covers profile thresholds, shared-limitation deduplication, symbol retention, compact activity fields, aggregate evidence shape, and report size expectations.

## Protected behavior
- No edits to TSETMC ingestion, Codal acquisition, Agah capture, opportunity scoring formulas, market-data freshness gates, or broker actions.
- Research priority remains a relative review priority, not a buy/sell signal.
- Unknown source timestamps remain unverified.
- No broker order is placed, edited, or cancelled.

## Branches
- Base: \`fix/v081-offline-inference-diagnostics-2026-12-29\` at \`3f43e43b7452619e1a7e6109f140a4a1151ad9dd\`.
- Backup: \`backup/pre-smart-output-manager-2026-12-30\`.
- Feature: \`prototype/smart-output-manager-2026-12-30\`.

## Verification
- Baseline checks at base commit: successful (run 52684590653).
- New output-manager unit tests and backend/mobile checks at commit \`730e82ec126cff479bbcde95f6face4faca79d5e\`: successful (run 52684813977).
- Latest component integration commit: \`e16a791142fdf880ac5e963a6c62d36354eafe81\`; backend/mobile checks and Android APK build are running (runs 52684880210 and 52684880229).
- No APK is considered install-ready until the latest head's APK build completes successfully and its artifact is verified.
- On-device tests with 3, 5, 10, and 20 symbols remain required to confirm actual output size, latency, and model behavior.

## Current limitation
The compact report and per-batch evidence are implemented, but exact token usage and end-to-end inference latency still require measurement on the target Android device.