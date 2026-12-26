# Technical Plan

## Runtime architecture

- Android/Expo mobile app is the runtime product.
- Public TSETMC, TSE and Codal requests originate directly from the user's phone.
- Source-specific parsing, normalization, quality checks, watchlist calculations and deterministic analysis run locally in the app.
- Optional Qwen3 GGUF inference runs on-device through llama.rn after the user downloads and loads the model.
- Watchlist preferences are stored locally with AsyncStorage. No SADI-hosted database or backend is required for public market-data access.

## GitHub responsibilities

- Source control and review on prototype branches.
- Automated backend-reference tests, mobile typechecking and unit tests.
- Standalone Android APK builds.
- No scheduled live-market polling or data collection from GitHub-hosted runners.

## Data quality

- Keep source timestamp separate from device receive time.
- Treat dEven/hEven as unverified candidates until independently validated.
- Distinguish transport success, schema recognition, instrument identity and source freshness.
- Reject zero/missing prices as unavailable; do not infer missing fields or units.
- Preserve distinct instruments even when their ticker text matches; remove only exact duplicate payload rows.
- Stale, incomplete, ambiguous or unverified observations cannot produce definitive trading recommendations.

## Public-source limitations

TSETMC/TSE endpoints are public or community-observed interfaces, not guaranteed stable APIs. They may change, rate-limit, block traffic, or behave differently across networks. Direct phone connectivity and real-network device validation are required. No paid API key or hosted server is assumed.

## Broker boundary

All broker-related features remain read-only and user-guided. No credentials, OTP, CAPTCHA bypass, hidden session data, or automatic order placement/modification/cancellation.
