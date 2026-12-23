# Integrated Agah Data Bridge and Portfolio Radar — Design

**Date:** 2026-12-23  
**Status:** Approved by the user in conversation; implementation branch only.

## Intent
Deliver one installable Android prototype that consolidates the agreed Agah browser, data bridge, concise export, multi-page visible-data collection, and evidence-grounded portfolio analysis. The current single-page snapshot flow is insufficient and must not be presented as a complete account scan.

## Goals
- Keep the official Agah login inside the existing HTTPS-restricted WebView.
- Let the user navigate the account and explicitly capture each visible page; collect multiple snapshots into one in-memory session.
- Show coverage (pages captured, unique URLs, tables, capture times) and visibly mark that this is a user-guided scan, not an unrestricted API or hidden endpoint.
- Provide separate actions for concise report copy and raw-data copy.
- Pass all collected snapshots directly into offline analysis without clipboard use.
- Surface loading, empty data, parse errors, model errors, stale/unknown source timestamps, and incomplete coverage.
- Keep account data in memory only; clear it explicitly when requested and never upload it.
- Preserve manual-only trading and existing dashboard/radar/watchlist behavior.

## Non-goals
- No scraping of hidden application state, private APIs, cookies, credentials, OTPs, CAPTCHA or access-control bypass.
- No automatic order placement, cancellation, modification, or broker actions.
- No claim that every account page is scanned automatically; inaccessible/unvisited pages remain uncovered.
- No server-side persistence of brokerage data.

## Approaches
1. **Keep one-page capture and add export buttons:** smallest change, but does not satisfy multi-page coverage or comprehensive analysis.
2. **User-guided multi-page capture in the existing WebView (chosen):** user navigates normally and taps capture on each page; snapshots are deduplicated by URL and aggregated in memory. This is compatible with visible-page access and auditable coverage.
3. **Automated traversal/private API integration:** rejected because route semantics and broker authorization are not established, it may cross access boundaries, and it would falsely imply complete coverage.

## Architecture
- AgahBrowser owns the in-memory collection and WebView navigation/read lifecycle.
- A pure data module normalizes snapshot metadata, deduplicates pages, creates a concise copy report, and serializes raw snapshots for a separate copy action.
- App passes the full captured collection into the existing offline assistant evidence payload. The model remains an explanatory layer; source status and limitations remain explicit.
- The report UI displays capture coverage and the last result; copy actions are independent from analysis.
- Version increments to 0.7.0 / Android versionCode 22 on the experimental branch only.

## Safety and privacy
Visible DOM text and tables are captured only after the user taps the read action. Snapshot data remains in app memory, is not persisted to AsyncStorage or uploaded, and can be cleared. The official Agah domain allowlist remains enforced. No broker action is automated.

## Acceptance criteria
- Capture at least two distinct Agah pages in one session and show both in the collection.
- Re-capturing the same URL updates its snapshot instead of duplicating it.
- Concise report and raw data copy buttons copy different content.
- Direct analysis receives all collected pages, not only the most recent page.
- A failed/empty capture does not erase previously captured pages.
- UI indicates how many pages were captured and that the scan is user-guided/incomplete until all relevant pages are visited.
- Typecheck, pure-module tests, existing regression tests, backend tests, Android APK build, and on-device checks are reported separately.
- No order-writing capability is introduced.

