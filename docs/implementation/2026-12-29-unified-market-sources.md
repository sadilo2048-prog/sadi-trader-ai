# Unified TSETMC + Codal + Agah market intelligence

Date: 2026-12-29
Branch: `prototype/market-intelligence-unified-sources-2026-12-29`

## Agreed behavior

- TSETMC public data is collected directly by the app without an API key.
- MarketWatch rows are normalized and exact duplicates removed.
- Missing MarketWatch event dates may be cross-checked against `GetClosingPriceDailyAllInst`, but only when the instrument code is unique and the positive closing price matches exactly.
- The cross-check remains same-provider evidence. It does **not** promote a timestamp to independently verified or prove that a quote is live.
- Market-wide context is fetched separately from `GetMarketOverview/0`; unknown response schemas are surfaced rather than guessed.
- Codal notices are scanned sequentially for each selected watchlist symbol (up to 20 per pass) to respect public-service request limits. Five latest notice summaries are retained per symbol; latest report detail is read for the first six symbols to bound network time and the 4096-token offline model context. The unified report and UI retain the fetched detail.
- The latest Codal detail may include extracted report text and tables. Independent attachments and all historical report pages are not yet guaranteed to be covered.
- TSETMC and Codal websites are available in an embedded read-only WebView. The WebView is for viewing only; ingestion is independent of whether the page is open.
- Agah remains read-only. No order placement, edit, or cancellation is implemented or authorized.

## Pipeline

`TSETMC MarketWatch + daily-all cross-check + MarketOverview`
and
`Codal per-symbol notice metadata`
feed the unified watchlist intelligence component. It adds source observations, coverage, timestamps, quality limitations, and notice metadata to the same evidence payload used by the offline model. The deterministic report remains available even if the offline model is unavailable.

## Data-quality rules

- Phone receive time is never substituted for a source timestamp.
- Unknown MarketOverall schema, HTTP errors, empty responses, and Codal blocked/unavailable states are visible.
- Codal requests are sequential and capped at 20 unique symbols per pass; excess symbols are explicitly marked skipped.
- Exact instrument identity and exact positive close-price match are required for daily-all timestamp fallback.
- Same-provider timestamp enrichment remains `candidate_unverified`; `verified` remains zero.
- A zero/missing TSETMC event date with a valid clock is preserved as time-only evidence; it is never promoted to a complete timestamp.
- Offline Qwen output streams to the UI, and inference diagnostics record callback/output token counts, elapsed time, parser output, and technical errors. If inference fails, the deterministic report remains available.
- No missing data is interpreted as zero, and no score is described as probability of profit.
- No broker order is submitted, edited, or cancelled.

## Verification still required

1. GitHub Actions typecheck and unit tests on this branch.
2. Live Android connectivity test from the user's phone for TSETMC and Codal, including HTTP/schema/coverage report.
3. Confirm actual MarketOverview fields and daily-all matching rates against a live market session.
4. Confirm embedded WebView rendering and scrolling on Android 16.
5. Produce and install a new APK only after CI passes; phone-side behavior remains unverified until tested.

## Known limitations

- TSETMC CDN endpoints are public but not a stable documented API; they can change or apply network/geographic restrictions.
- MarketOverview may not expose a source timestamp. If absent, freshness remains unknown.
- Codal's automatic scan reads the latest report detail per symbol when available, but does not guarantee complete parsing of independent attachments or all historical reports.
- WebView does not serve as the data transport or extraction engine.
