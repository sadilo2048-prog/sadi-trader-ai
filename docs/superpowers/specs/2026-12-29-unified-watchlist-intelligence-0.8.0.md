# Unified Watchlist Intelligence — 0.8.0

Date: 2026-12-29

## Goal

Provide one dashboard view that automatically combines the online market-monitoring pipeline, deterministic watchlist research ranking, and the on-device Qwen3 assistant. The user should not need to navigate between the radar, watchlist, and offline-assistant pages to receive the shared analysis.

## Implemented

- Added `UnifiedWatchlistIntelligence` to the main dashboard.
- The component reads the saved local watchlist and evaluates every selected symbol through the same pipeline.
- Fetches the existing TSETMC MarketWatch snapshot directly from the Android device.
- Runs the existing deterministic opportunity research engine for each selected watchlist symbol.
- When the Qwen3 model file is already on the device, attempts one automatic model load per app process and uses the offline model to explain the combined evidence.
- Model download is never automatic. The dashboard provides an explicit download/activation action; the model is approximately 1.28 GB.
- Refreshes automatically on dashboard entry, watchlist changes, app foreground return, and every five minutes while the dashboard is active.
- Stores the last usable market snapshot in local app storage. If a new online request fails, the saved snapshot remains available for offline explanation, with its original receive time preserved.
- Cached data is not given a fresh research rank. The report explicitly identifies it as cached and stale/temporally unverified.
- Displays symbol prices/activity, relative research priority, confidence, evidence coverage, reasons, limitations, and the offline assistant's narrative in one place.
- Adds one action to copy the complete deterministic and AI output together.
- Bumps app/package version to 0.8.0 and Android versionCode to 32.

## Evidence and safety rules

- The TSETMC endpoint currently used is a public, undocumented endpoint. Its HTTP response and phone receive time do not prove source freshness.
- Source timestamps remain unverified; the evidence payload explicitly reports this.
- Ambiguous or missing symbol matches are not assigned a price or research rank.
- Research priority is a relative review priority, not a probability of profit or a buy/sell signal.
- A missing source or report is never treated as evidence that no event exists.
- No broker order is submitted, edited, or cancelled. No broker credentials or session tokens are sent to the model.

## Current limitations

This is the first integrated dashboard stage, not the full multi-source research specification. The unified automatic path currently consumes TSETMC MarketWatch plus locally stored monitoring history. Automatic per-symbol order-book/history/real-legal collection, Codal disclosure retrieval, issuer fundamentals, sector/peer data, macro/FX/commodity feeds, and news/event aggregation are not yet all connected to this shared pipeline. These must be added as independently validated adapters before the output can claim comprehensive market coverage.

The offline model is optional until the user downloads it. If it is not downloaded or cannot be loaded, the deterministic online report still appears, and the dashboard explains that the local language-model layer is unavailable.

## Verification

- CI workflow: `.github/workflows/tests.yml` compiles the new evidence builder and runs its unit test.
- APK workflow: `.github/workflows/build-android-apk.yml` includes the new component, evidence builder, and test before packaging.
- The Android build is a prototype artifact only. Installation and runtime behavior on the user's phone must still be confirmed.
- The protected `main` branch and pre-change backup branch remain untouched.
