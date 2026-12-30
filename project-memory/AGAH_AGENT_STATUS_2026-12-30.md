# SADI Agah Agent — status 2026-12-30

## Current task
Improve automatic, read-only collection of visible Agah pages after the user's 2026-12-30 capture showed one page, no extracted tables, and `completeAccountScan: false`.

## Safety and scope
- Android app only; user starts the scan after signing in.
- Read visible page content and visible navigation destinations only.
- No clicking unknown controls, form submission, hidden DOM/state access, credential/OTP/cookie/token collection, CAPTCHA bypass, or broker actions.
- Never claim a complete account scan solely because the discovered-link queue is exhausted.
- `main`, reference branches, and production remain unchanged; PR #10 remains Draft and unmerged.

## Changes on `prototype/sadi-trader-completion-2026-12-27`
- Created backup branch `backup/pre-agah-coverage-expansion-2026-12-30` from prior head `927c9bcba762be487bcd541c5aa8c6027f3119e0`.
- Expanded visible navigation discovery in `mobile/agah-dom-extractor.ts` to include explicit visible `href`, `data-href`, `data-url`, and `routerlink` targets; deduplicates destinations. It does not click controls.
- Added scan metadata to `mobile/agah-data.ts` and raw report: status, attempts, successful captures, failures, discovered/queued/skipped links, page cap, start/end timestamps.
- Updated `mobile/AgahBrowser.tsx` to display scan counters, allow the user to stop a scan, continue after individual page read/load failures, wait longer for dynamic content, and distinguish an exhausted queue from reaching the page cap.
- Kept `completeAccountScan: false` unconditionally.
- Added tests for zero discovered links, capture-vs-attempt counters, raw scan metadata, and SPA navigation target selectors.

## Verification
- Backend tests, TypeScript typecheck, mobile tests, and generated build identity verification passed on commit `227c7bae91bc82fd3d8627446eedd34cd403f8bd`.
- CI run: https://github.com/sadilo2048-prog/sadi-trader-ai/actions/runs/52693718194
- APK build run: https://github.com/sadilo2048-prog/sadi-trader-ai/actions/runs/52693718184 — at the time of this note, Gradle release APK build was still running; do not distribute until artifact upload and identity verification succeed.
- Earlier failed CI runs were on intermediate commits before the coverage wording fix; the latest checks run above is the relevant validation.

## Required on-device validation
After the APK is verified and installed:
1. Sign in to Agah manually.
2. Open the market watch page or another relevant visible account page.
3. Start the read-only scan.
4. Copy the raw report and check discovered links, attempted pages, captured pages, failures, table/row counts, and per-page timestamps.
5. Compare coverage against the actual visible Agah navigation; pages exposed only through non-link controls may still require a separately reviewed, explicitly safe navigation strategy.
6. Do not mark the account scan complete until the user verifies the expected sections and data fields on-device.

## Next implementation stage
Use the on-device report to refine Agah-specific page discovery and DOM table extraction. Validate portfolio holdings, cash, orders/history, and watchlist independently; retain nulls for unavailable values and report conflicting/old timestamps explicitly.
