# Technical Plan

## Initial shape
- `backend/`: source adapters, normalization, quality checks, API and tests
- `android/`: Android client (deferred until connectivity proof)
- `docs/`: source register, decisions, acceptance criteria and operating notes

## Backend design principles
- One adapter per data source; isolate source-specific parsing.
- Normalize instruments and market observations into internal models.
- Keep source time and retrieval time distinct.
- Make freshness thresholds configurable per data type.
- Treat source failures as explicit states, not empty successful responses.
- Keep secrets out of Git; use environment variables and local secret stores.
- Unit-test parsers with sanitized fixtures, but clearly mark fixtures as test-only.

## Planned prototype sequence
1. Research and register accessible official market-data sources.
2. Implement the smallest real-data adapter and health check.
3. Add a second source for corroboration where feasible.
4. Implement normalization, freshness and conflict detection.
5. Add repeatable automated tests and a connectivity report.
6. Only then choose and implement the Android client integration.

## Decision rule
A source is not considered integrated merely because a page loads. The required fields, timestamps, repeatability, access permissions and failure behavior must be verified.
