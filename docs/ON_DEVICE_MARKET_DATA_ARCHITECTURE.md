# On-device market data architecture

Last reviewed: 2026-12-26

## Goal

Run SADI TRADER AI as a phone-first decision-support app without a paid market-data API key, paid application server, or server-side market-data processing.

## Runtime flow

1. The Android app requests public market data directly from the phone's network connection.
2. The TSETMC MarketWatch response is parsed, exact duplicate payload rows are removed, and instrument rows are normalized on the device.
3. Data-quality checks run locally: symbol coverage, ambiguous duplicate tickers, missing/invalid event timestamps, positive-price checks, and explicit transport/schema failures.
4. Existing deterministic modules calculate watchlist insights, relative market attention, symbol changes, and risk features on the phone.
5. The optional Qwen3 GGUF model runs locally through llama.rn to explain supplied evidence. It is not a market-data source and must not invent missing facts.
6. The watchlist is stored in device-local AsyncStorage. Market snapshots remain in app memory unless a separately reviewed local-cache feature is added.

## Direct public sources

- TSETMC public CDN: full MarketWatch, per-instrument quote/order-book/history and client-type endpoints.
- TSE public gateway: used by the diagnostic screen for cross-source comparison; not a stable documented API.
- Codal: public search and disclosure pages, fetched directly by the app when requested.
- Agah: user-guided, read-only capture of pages visible in the in-app browser. This is not a complete account API or automatic account scan.

These endpoints are public/community-observed interfaces, not guaranteed service contracts. They may change, rate-limit, block traffic, or behave differently across networks. A successful HTTP response is only transport evidence.

## Time and data-integrity rules

- receivedAt is the time the phone received the response; it is never presented as source time.
- TSETMC dEven/hEven values remain candidate_unverified until their semantics and accuracy are independently verified.
- A timestamp candidate is not a verified live timestamp.
- Missing or invalid source time means freshness is unknown; it must not be silently filled with the phone clock.
- Same ticker text with different instrument IDs is retained and flagged as ambiguous, not merged into one instrument.
- Exact duplicate payload rows may be removed; distinct instruments are not deduplicated by ticker alone.
- HTTP errors, empty payloads, invalid JSON, and unknown response envelopes are explicit failures.
- Incomplete, stale, ambiguous, or unverified evidence must block a definitive trade recommendation.

## No paid runtime service

- The mobile app does not need a SADI backend URL, API key, or hosted database to fetch or process public market data.
- TSETMC/TSE/Codal requests originate from the user's phone.
- Normalization, calculations, and optional AI explanation run locally.
- The optional offline model requires a one-time user-initiated download (about 1.28 GB); after download it can be loaded and used offline. Market-data refresh itself still needs internet.
- The backend directory is retained for isolated tests and historical/read-only adapter reference; it is not required by the Android app and must not be deployed as a paid runtime service without separate approval.

## GitHub's role

GitHub is limited to source control, code review, automated tests/typechecking, and Android APK builds. Live market-data probes and scheduled five-minute data collection from GitHub-hosted runners have been removed from this prototype branch. This avoids treating a foreign CI runner as the user's market-data connection and avoids using Actions as a data-collection server.

GitHub Actions remains subject to its applicable usage limits. Keep builds manual or change-triggered and do not add recurring data polling.

## Trading boundary

This app is a read-only decision-support tool. It must not log into a broker to place, modify, or cancel orders. Any eventual buy/sell output is informational only; the user reviews and submits every order manually. No order API or automatic trading path is part of this architecture.

## Acceptance checks

- The app fetches MarketWatch directly from the Android device.
- Unit tests cover valid, empty, malformed, blocked, duplicate, and ambiguous payloads.
- TypeScript checks and mobile unit tests pass in GitHub Actions.
- The standalone APK builds from the prototype branch.
- Device testing confirms real-network access, actual response envelope, record coverage, and failure behavior.
- Device testing is still required to establish whether the current public endpoint is reachable on the user's Iranian network and whether its source timestamps can ever be independently verified.
