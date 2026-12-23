# SADI TRADER AI — AI Market Radar Architecture

Status: experimental engineering foundation, not a validated trading system.
Branch: `prototype/ai-market-radar-alerts-2026-12-23`

## Product behavior

The intended system is an offline-first Persian market assistant with online market-data refresh. Deterministic calculations own all prices, indicators, position sizing, scenario arithmetic and alert eligibility. A language model may explain evidence, compare reports and answer questions, but may not invent market observations or override data-quality gates.

## Analysis horizons

- Intraday: 1–2 trading days; requires fresh multi-source quotes and synchronized 1m/5m/15m candles.
- Short swing: 3–7 trading days; requires fresh multi-source quotes and validated adjusted daily history.
- Position swing: 1–4 weeks; requires fresh multi-source quotes and validated adjusted daily history.

Every horizon must report entry zone, support, resistance, stop, staged targets, holding window, share sizing, fee/slippage-adjusted scenario values and loss at stop. These are conditional scenarios, not guaranteed returns or probability forecasts.

## Fail-closed evidence gates

An actionable candidate is blocked unless:
- At least two independent sources agree on exact ISIN and fresh quote timestamps.
- Price disagreement is at most 1% (configurable only after source-specific validation).
- The required candle history is present and structurally valid.
- Adjusted daily history is verified for multi-day horizons.
- Order-book bid/ask and depth are available and valid.
- Turnover and user risk/capital inputs are valid.

A received-at timestamp on the phone or server is not a source timestamp. Missing, stale, future-dated, conflicting or ambiguous observations block actionable output.

## Alert policy

Buy and sell alerts have distinct semantic channels and sound mappings. Repeated alerts with the same symbol, side and evidence key are suppressed during a cooldown. Two WAV assets and separate Android notification channels are configured, and a local notification helper is present. The helper is not yet called by a live signal producer, the app has no user-facing alert opt-in control yet, and remote push delivery is not configured.

## Background operation

A suspended Android app cannot be relied on for uninterrupted high-frequency polling. Continuous monitoring needs a reachable server-side scheduler, persistent data source, push delivery credentials and a tested notification route. Local background tasks are supplemental and OS-limited. Never claim background coverage until a device-locked test proves delivery.

## Offline language model

The app is Expo SDK 54 / React Native 0.81.5. A local GGUF runtime is not installed yet. `llama.rn` is a technically plausible candidate: its current React Native AI integration documents React Native 0.76+ support and an Expo CNG config plugin. This compatibility claim is not a successful build/test of this app. Before adding the native runtime or selecting a model, test Android ABI support, model license, Persian performance, RAM, thermal load, battery and startup latency on the target device. Until then, the deterministic engine and evidence-grounded assistant context are the AI foundation; do not claim a fully offline LLM is already running.

## Agah boundary

No official public account API has been verified. Browser/mobile automation must not bypass authentication, CAPTCHA, OTP, access controls or Agah terms. Prefer user-authorized exports or an approved read-only integration. Do not store broker passwords or place orders.

## Validation before live alerts

1. Confirm source schemas, instrument identity and timestamps from real trading sessions.
2. Validate every field and unit against authoritative documentation and independent samples.
3. Build point-in-time historical data and prevent look-ahead/survivorship bias.
4. Backtest with fees, tax, spread, slippage, queue and fill constraints.
5. Use walk-forward and out-of-sample validation; report expectancy, drawdown and regime breakdown.
6. Paper-trade and compare intended vs executable fills.
7. Only then enable candidate alerts; always retain a no-opportunity state.

## Safety boundary

Read-only market analysis only. No automatic broker orders. No guaranteed profit claims. No actionable signals from provisional attention rankings or unverified market snapshots.


## Market context and TSETMC instrument evidence — 2026-12-23

- Added `mobile/market-regime.ts`: fail-closed market regime classification using daily index candles, market breadth (advances/declines/unchanged), volatility and turnover ratio. Stale or missing evidence returns `unknown`, defensive posture and blocks new candidates. It does not create a standalone trade signal.
- Added deterministic tests for bullish/bearish/unknown regimes, stale timestamps, missing breadth and zero breadth.
- Added a read-only FastAPI adapter `GET /market/instruments/{ins_code}/snapshot` for TSETMC public CDN quote and best-limit endpoints. It validates numeric instrument codes, returns transport/receive timestamps separately from source event time, checks echoed instrument identity, preserves raw field names, handles empty books and never enables trade signals.
- Public TSETMC CDN endpoint patterns were cross-checked against community endpoint references; these endpoints are unofficial/undocumented and must not be treated as an exchange SLA or guaranteed permission. Field mappings and event timestamps remain explicitly unverified until live payload sampling and independent validation. No signal generation is enabled by this adapter.
- CI caught timestamp-regex escaping and test fixture indexing mistakes. They are being corrected; do not mark the new market-data adapter as validated until the latest CI is green.
- Backup before market regime work: `backup/pre-market-regime-engine-2026-12-23`, base `6404256061391968b31125aaeb482d88a8ba5a72`.


## Multi-factor stock feature engine — 2026-12-23

- Added `mobile/market-features.ts`: EMA20/50 trend, RSI14, MACD histogram, Bollinger position, ATR%, relative volume, 20-session relative strength vs benchmark, bid/ask spread, order-book imbalance, and turnover ratio.
- All feature calculations require verified instrument identity, fresh daily/intraday/benchmark timestamps, sufficient candle history, valid order-book depth, turnover baselines, and a market regime that permits new candidates. Missing/stale evidence blocks the score.
- This is a deterministic research feature layer, not a trained ML model and not a live buy/sell signal. RSI uses Wilder smoothing and MACD histogram uses the standard EMA12/EMA26/EMA9 structure; calculations are covered by deterministic tests.
- Added deterministic tests for bounded indicators, stale-data rejection, unverified identity rejection, and bearish-regime veto.


## Read-only portfolio position management — 2026-12-23

- Added `mobile/position-management.ts` to review an existing holding using verified instrument identity, fresh quote timestamp, cost basis, quantity, stop/targets, ATR-based trailing stop, holding horizon, fee/slippage assumptions and market regime.
- Outputs hold / partial-risk-reduction review / exit review / blocked; calculates estimated net P&L after modeled transaction costs. Every result is manual-only; no broker order submission or modification exists.
- Stale/missing quote, invalid position, missing candle history, unknown market regime or invalid cost inputs block the review.
- Added tests for target-one trim, hard-stop exit, stale quote block and identity block.


## Evidence-grounded assistant prompt — 2026-12-23

- Added `mobile/ai-assistant-prompt.ts` to build Persian system/user messages for a local or optional remote language model.
- The system instructions prohibit invented quotes, timestamps, indicators, probabilities, news and trade signals; require separation of observed facts/calculations/assumptions; force abstention on stale, conflicting or unverified evidence; and prohibit broker order execution.
- External market/source text is passed as JSON data in the user message, not inserted into system instructions.
- Added tests for grounding, limitations propagation, empty and oversized questions.
- Candidate offline model for evaluation: `ggml-org/Qwen3-1.7B-GGUF:Q4_K_M` (about 1.28 GB, Apache-2.0, multilingual 100+ languages). This is only a candidate, not installed or tested. `llama.rn` supports the current React Native generation and Expo config plugin, but a custom native development/release build is required; the target Xiaomi 13T CPU performance, Persian quality, RAM/heat/battery and model loading must be measured before enabling it.


## Offline inference integration — 2026-12-23

- Added `llama.rn@0.13.0` and Expo SDK 54-compatible `expo-file-system@~19.0.24`; Android New Architecture is explicitly enabled. OpenCL/Hexagon acceleration is disabled because the target Xiaomi 13T is a MediaTek device; inference starts on CPU to avoid assuming Qualcomm hardware.
- Added explicit-download model manager for `ggml-org/Qwen3-1.7B-GGUF`, pinned to commit `daeb8e2d528a760970442092f6bf1e55c3b659eb`, Q4_K_M file size 1.28 GB, Apache-2.0, published SHA-256 `d2387ca2dbfee2ffabce7120d3770dadca0b293052bc2f0e138fdc940d9bc7b5`. The app currently checks HTTP success and minimum file size only; it does not calculate the local SHA-256, so integrity status remains explicitly unverified.
- The model is not bundled in the APK and is not downloaded at startup. The user must explicitly download it, then load it into memory. Inference uses a bounded 4096-token context, four CPU threads, no GPU layers, no thinking mode, and a 384-token response limit.
- Added a Persian offline assistant panel with download/load/unload controls and a question box. The assistant receives only current partial evidence plus explicit missing-data limitations; it cannot place orders.
- Native runtime compatibility is not yet considered complete until an Android native smoke build succeeds and the app is tested on the actual Xiaomi 13T for model load time, tokens/sec, memory pressure, heat, battery and Persian response quality.
- The current model is a small local explainer, not a financial forecasting model. All numeric market features and risk decisions remain deterministic and separately testable.


## Global cross-asset risk overlay — 2026-12-23

- Added `mobile/macro-risk.ts`: optional context from S&P 500, Nasdaq 100, VIX, Brent, gold, USD/IRR and US 10-year yield inputs. It requires verified sources and fresh timestamps; missing or stale core equity/VIX observations produce `unknown`, never a guessed risk state.
- It distinguishes risk-on / neutral / risk-off, flags currency stress and commodity shocks separately, and proposes only a research risk-budget multiplier. It does not infer a local sector buy/sell signal from foreign-market moves.
- The module is not yet connected to a live global data provider; do not show it as live until provider terms, timestamps, and cross-source checks are validated.
- Added tests for risk-on/off, missing VIX, stale data and unverified feeds.


## Read-only Codal disclosures and statements — 2026-12-23

- Added `mobile/codal-client.ts` for direct, read-only calls from the user's phone to Codal search and letter pages. It supports Jalali date filters, company symbol, category/type, report period, tracing number, PDF/Excel links, and extraction of visible financial-statement tables from the page datasource.
- Requests are serialized with a minimum 2.2-second gap, cached (search 2 minutes, letter 1 hour), and never automatically retried after HTTP 429 or 403. A 429 activates a 60-second cooldown; 403 is reported as possible geo/access restriction. No CAPTCHA solving or access bypass is implemented.
- Important deployment constraint: Codal's own service and independent client documentation report direct Iran-network access requirements and rate limiting. This module runs from the mobile device so it can use the user's direct Iranian connection when available; if the phone is routed through a non-Iran VPN, it may be blocked. Do not proxy through an arbitrary foreign backend.
- Codal's public search API is not a documented official API; its response schema and availability may change. The client treats schema changes and access failures as unavailable, not as empty/negative financial data.
- Added tests for search, letter parsing, financial table extraction, units, Jalali date validation, caching, 429 cooldown and 403 restrictions.


## Direct TSETMC mobile evidence client — 2026-12-23

- Added `mobile/tsetmc-client.ts` for direct, read-only calls from the phone to TSETMC public CDN: current closing-price info, best limits, daily closing history and individual/non-individual client-type volume.
- Requests are serialized and cached per endpoint; HTTP 429 activates a cooldown and no automatic retry. Instrument code is validated and returned `insCode` must match the requested instrument.
- The module preserves company ISIN separately from instrument identity, computes top-of-book depth/imbalance and individual/non-individual net volume, and marks `dEven/hEven` as unverified. It explicitly labels history as unadjusted and client-type data as volume, not cash flow.
- Raw evidence never enables signals. A complete quote/book/history response is still not sufficient for a trade recommendation until source timestamps, adjusted history, corporate actions and source independence are verified.
- Added tests for quote identity, best limits, daily history, client-type flow, and identity mismatch.
