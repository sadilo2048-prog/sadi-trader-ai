# Integrated Agah Data Bridge and Portfolio Radar Implementation Plan

> **For agentic workers:** Implement the plan task-by-task and verify each task before continuing. Steps use checkbox syntax.

**Goal:** Build an installable 0.7.0 Android prototype that aggregates user-captured visible Agah pages, exports concise and raw reports separately, and sends the full collection directly to offline analysis.

**Architecture:** Keep the existing official-domain WebView. Add a pure snapshot utility module for deduplication and reports; let AgahBrowser own the in-memory collection and pass it to App; extend the assistant evidence with all collected pages and explicit coverage limitations.

**Tech Stack:** Expo 54, React Native 0.81, TypeScript 5.9, react-native-webview, expo-clipboard, existing llama.rn offline model.

**Spec:** `docs/superpowers/specs/2026-12-23-integrated-agah-radar-design.md`

## Global Constraints
- Experimental branch only: `prototype/integrated-agah-radar-2026-12-23`.
- Backup branch: `backup/pre-integrated-agah-radar-2026-12-23`.
- Do not modify `main` or merge PRs.
- Keep Agah access limited to user-visible HTTPS pages on `agah.com` and subdomains.
- No credential, OTP, cookie, hidden DOM/API, CAPTCHA or permission bypass.
- No account data persistence or external upload.
- No automatic order placement, cancellation or modification.
- Version 0.7.0 and Android versionCode 22 on this branch.

## Review Focus
- Re-capture same URL: update existing snapshot, do not duplicate.
- Empty or failed capture: retain previously collected snapshots.
- Navigation to a non-Agah URL: block it and preserve the collection.
- Large page text/tables: apply bounded per-page and total evidence limits; disclose truncation.
- Offline model unavailable, slow, or throws: show actionable error and always clear busy state.

---

### Task 1: Snapshot aggregation and report utilities

**Files:**
- Create: `mobile/agah-data.ts`
- Create: `mobile/agah-data.test.ts`

**Interfaces:**
- `AgahPageSnapshot`: title, url, capturedAt, text, tables.
- `upsertAgahSnapshot(pages, next)`: returns a new list; replace matching URL, otherwise append; cap retained pages at 30.
- `buildAgahShortReport(pages)`: concise Persian report with page count, titles, capture time, text/table counts, and explicit user-guided coverage.
- `serializeAgahRawData(pages)`: JSON string with snapshots and truncation metadata.

- [ ] Write tests for append, same-URL replacement, cap, empty report and raw JSON.
- [ ] Run the pure TypeScript test and confirm expected failures before implementation.
- [ ] Implement bounded, deterministic helpers.
- [ ] Run tests and typecheck.

### Task 2: Multi-page capture and export UI

**Files:**
- Modify: `mobile/AgahBrowser.tsx`

**Interfaces:**
- Props: `onAnalyze(question, pages)`, `onPageRead(pages)`, `canAnalyze`, `analysisResult`, `onClear`.
- Add separate copy-short-report and copy-raw-data actions.
- Add a captured-pages list with page title, URL host/path, capture time, and remove action.
- Retain the current WebView loading timeout and domain allowlist.

- [ ] Add UI tests where supported or extract all aggregation logic to tested pure functions.
- [ ] Implement in-memory collection, per-URL upsert, removal and clear.
- [ ] Ensure failed/empty reads never clear earlier snapshots.
- [ ] Verify copy buttons produce distinct strings and analysis does not invoke clipboard.

### Task 3: Full-collection assistant evidence

**Files:**
- Modify: `mobile/App.tsx`
- Modify: `mobile/ai-assistant-prompt.ts` only if evidence typing requires it.

**Interfaces:**
- Store `AgahPageSnapshot[]` in App.
- `handleAskOfflineAssistant(question, pages)` includes all pages in evidence, each with URL, title, capture time, visible text and bounded tables.
- Add source observation per page and a limitation that this is a user-guided sample, not a complete account scan.

- [ ] Verify two captured pages both appear in the evidence payload.
- [ ] Keep source timestamps unknown unless explicitly supplied by the page.
- [ ] Ensure assistant errors are rendered and busy state resets in `finally`.

### Task 4: Version and build metadata

**Files:**
- Modify: `mobile/app.json`
- Modify: `mobile/package.json`
- Modify: `mobile/App.tsx`
- Modify: `.github/workflows/build-android-apk.yml` if path filters need adjustment.

- [ ] Set app/package version to 0.7.0, Android versionCode to 22, and APP_VERSION to 0.7.0.
- [ ] Run existing tests, backend tests and mobile typecheck.
- [ ] Build standalone release APK and verify artifact exists.
- [ ] Open a draft PR; do not merge.

### Task 5: Release and device validation

**Files:** no product-code changes unless a verified defect is found.

- [ ] Publish the APK artifact link only after successful build.
- [ ] Ask user to install and test login, page capture, multi-page collection, copy-short, copy-raw, direct analysis, clear, and loading/error recovery.
- [ ] Convert each reported defect into a reproducible case and fix on this branch with regression coverage.
- [ ] Do not claim full-page coverage or production readiness based on CI alone.

