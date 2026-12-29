# SADI TRADER AI — Comprehensive Market Intelligence Specification

Date: 2026-12-29
Status: Design baseline for implementation
Target branch: `prototype/comprehensive-market-intelligence-2026-12-29`
Backup branch: `backup/pre-comprehensive-market-intelligence-2026-12-29`
Base commit: `8d7a930508a82ee6bc501408a646f753ef663b48`

## Product requirement

Every selected symbol must be evaluated using the freshest verifiable market data and all material, discoverable drivers that can affect its price. A single MarketWatch snapshot is not sufficient. The system must distinguish live market state from the last completed session and must never turn missing, stale, contradictory, or unverified inputs into positive scores.

This is a research and decision-support system only. It must not place, edit, or cancel broker orders.

## Core architecture

Implement five independent layers:

1. **Acquisition** — source-specific read-only adapters with request time, source timestamp, market date, symbol identity, source URL/endpoint, HTTP status, and raw-payload hash.
2. **Normalization and identity** — canonical instrument identity (ISIN / TSETMC InsCode where available), symbol aliases, instrument type, market/board, industry/sub-industry, currency and units. Never join on short symbol text alone where ambiguity exists.
3. **Evidence and validation** — freshness, completeness, consistency, source authority, cross-source agreement, corporate-action adjustment, and missing-field reasons.
4. **Deterministic analytics** — calculations from validated inputs only; all formulas versioned and unit-tested.
5. **Narrative synthesis** — explain which evidence supports or contradicts a thesis. AI may summarize evidence but may not invent values, sources, catalysts, or probabilities.

## Required evidence domains for every selected symbol

### A. Live and session market state
- Market open/closed state, trading phase, exchange calendar, symbol state and suspension reason.
- Last trade, closing price, previous close, open, high, low, allowed price range, trade count, cumulative volume and value.
- Per-symbol source timestamp and market date; device receipt time is recorded separately.
- Session freshness status: live, delayed, last-session, stale, invalid, conflicting, unavailable.
- When market is closed: display the last completed session and its date; suppress live momentum/flow alerts and do not call cached values live.

### B. Market microstructure and order flow
- Best bid/ask and available depth (preferably five levels), spread, queue size, order-book imbalance, queue changes and limit-up/limit-down state.
- Trade-by-trade/tick data when available, trade count and size distribution, block trades, volume/value velocity.
- Real/legal participation, buy/sell counts and average trade size only when the source provides the fields and their meaning is validated.
- Distinguish observed fields from derived proxies. Do not label volume/price patterns as proven accumulation or distribution.

### C. Price history and technical structure
- Raw and corporate-action-adjusted OHLCV history, with adjustment provenance.
- Multi-timeframe trend and structure; support/resistance derived from reproducible rules.
- Momentum, moving averages, RSI, MACD, ATR/volatility, volume profile and relative strength.
- Detect gaps, breakouts, failed breakouts, abnormal range and volatility regime.
- Technical analysis must use completed candles or explicitly mark a partial live candle.

### D. Company disclosures and fundamental reports (Codal)
- Latest annual, interim and quarterly financial statements; audited/unaudited status and reporting period.
- Monthly production/sales reports, quantities, sales mix, revenue, cost, margins and year-over-year/month-over-month comparisons.
- EPS, operating profit, net profit, cash flow, debt, working capital, liquidity, capex and receivables/payables where reported.
- Material disclosures, corrections, clarifications, management forecasts, contracts, pricing changes and operational incidents.
- General meetings, dividend decisions/payment dates, capital increases, rights offerings, changes in board/management and ownership.
- Every disclosure must retain publication time, reporting period, tracing number, source link and whether superseded/corrected.

### E. Valuation and earnings quality
- P/E, forward P/E only where forecast provenance is explicit, P/S, P/B, EV/EBITDA where inputs support it, dividend yield and peer/sector comparisons.
- Earnings quality: cash conversion, recurring vs non-recurring income, margins, leverage, working capital and auditor qualifications.
- No ratio if numerator/denominator dates, units or consolidation basis do not match.

### F. Industry and peer context
- Correct industry/sub-industry mapping and peer basket.
- Sector index and peer performance, breadth, relative strength, valuation and liquidity.
- Industry supply/demand, capacity utilization, input costs, product prices, energy/gas/electricity constraints, export/import conditions and regulatory pricing.
- Compare a symbol against its sector and the market, not only against the user's selected watchlist.

### G. Macro, currency and commodity drivers
- USD/IRR and relevant FX regimes; official vs market rates must be separately identified.
- Inflation, interest rates, interbank rates, bond yields and competing fixed-income returns.
- Relevant global and domestic commodity benchmarks by company exposure: crude/oil products, copper, steel, iron ore, aluminum, petrochemicals, gas and other material inputs/outputs.
- Global market risk, major central-bank decisions, sanctions/trade restrictions, tariffs, fiscal/budget changes, energy policy and major domestic policy decisions.
- Use only source-backed observations; identify geographic and currency basis and publication timestamp.

### H. News and event intelligence
- Company-specific and sector-specific news from attributable sources.
- Official regulator/exchange/issuer announcements take precedence over media reports.
- Classify event type, affected business driver, expected direction (positive/negative/mixed/unknown), time horizon, confidence and supporting citations.
- Detect duplicate/syndicated stories and distinguish rumor, commentary, confirmed report and official disclosure.
- Never infer a causal price effect merely from headline sentiment.

### I. Portfolio and risk context (when user enables portfolio data)
- Position size, cost basis, cash, concentration, sector exposure, correlation, liquidity-to-position ratio and portfolio drawdown.
- Scenario analysis for market, FX, commodity, rate and company-specific shocks.
- Do not assume previously mentioned balances or positions are current; use only fresh user-authorized portfolio evidence.

## Source hierarchy and acquisition policy

- **TSETMC / exchange endpoints:** primary market observations for quotes, instrument identity, history, order book, trades, indices and market state. Existing app adapters must be audited before adding parallel adapters. Community endpoint documentation is a discovery aid, not proof of official stability.
- **TSE official gateway (webgw.tse.ir):** preferred where endpoints are confirmed and reachable from the Android device; preserve source and access constraints. Do not assume a cloud runner can reach endpoints that are only accessible from Iranian IPs.
- **Codal (codal.ir):** primary issuer-disclosure source. Use read-only search and issuer documents. Codal has no documented public API according to current research; treat observed web endpoints as undocumented and rate-limit/caching sensitive.
- **Issuer/exchange/regulator publications:** primary source for company, market and regulatory announcements.
- **Macro/commodity/news providers:** adapter-based and explicitly labeled by provider, license, latency and reliability. No paid API or API key may be silently introduced; use free/public sources first and expose unavailable coverage.
- Each source adapter needs health checks, bounded retries, caching, rate limiting, schema validation and graceful degradation.

## Freshness and confidence contract

For every evidence item store:
- `source_published_at` or `source_event_at` (nullable; never fabricate),
- `market_date`,
- `received_at_device`,
- `received_at_server` when applicable,
- `source_id`, `source_url`, `instrument_id`,
- `freshness_state`, `validation_state`, `coverage_state`,
- raw payload hash and parser/schema version.

Device receipt time is never substituted for source time. A date-only value is not a full timestamp. A matching second endpoint does not independently prove freshness unless it is an independent source and the field semantics are known.

Do not generate a current-session score if the market is closed, the quote is stale, or source time is invalid. A closed-market report may still evaluate the latest completed session and the latest published fundamental/news evidence, with each item dated.

## Scoring and report design

Replace the single opaque score with separate outputs:
1. **Market setup** — price/volume/order-flow/technical evidence.
2. **Fundamental outlook** — financial statements, operations, valuation and disclosures.
3. **Industry and macro exposure** — peers, commodities, FX, rates and policy.
4. **Catalyst balance** — dated positive, negative and uncertain events.
5. **Risk profile** — volatility, liquidity, event, leverage and concentration risk.
6. **Data reliability** — freshness, authority, completeness and consistency.

Each output includes its own score or explicit `not_evaluable`, evidence coverage, confidence, as-of time, strongest supporting factors, opposing factors and unresolved questions. Do not blend data reliability into opportunity attractiveness. Missing factors are not neutral and must not be assigned synthetic 50/100 values. No probability of profit or buy/sell instruction without validated methodology and separate approval.

## Report layout

For every selected symbol, in the same report:
- Market/session status and last verified update.
- Current/last-session price and key market statistics.
- Technical structure and volume/order-flow findings.
- Latest Codal filings and financial trend.
- Industry/peer comparison.
- FX/commodity/rate/policy exposures.
- Relevant news and upcoming events.
- Bull/base/bear scenarios with assumptions and invalidation conditions (not price targets unless evidence supports them).
- Risks, contradictory evidence and missing data.
- Separate data-quality panel with source links and timestamps.

Provide a market-wide context section before individual symbols: main/equal-weight/industry indices, breadth, turnover, market flows, market leadership and major macro/event context.

## Implementation phases

1. **Source audit and live-data foundation:** inspect current adapters and identify which endpoints provide validated quote time, session state, history, order book, ticks and real/legal fields. Test on-device, not only GitHub Actions. Fix stale/invalid timestamp handling first.
2. **Codal and issuer evidence:** search and parse latest reports, statements, monthly activity and material announcements; persist source links and corrections.
3. **History and deterministic analytics:** adjusted OHLCV, technical calculations, relative sector/market metrics and flow metrics with tests.
4. **Macro/industry/news adapters:** add free/public providers with source attribution, coverage and licensing checks.
5. **Unified research engine and UI:** evidence-linked per-symbol reports and market-wide dashboard; all selected symbols receive the same analysis pipeline.
6. **Validation and evaluation:** replay historical sessions, test stale/closed-market conditions, compare calculated fields with source values and measure false alerts. Do not enable trading actions.

## Acceptance criteria

- No claim of live data without a valid source timestamp and active session state.
- Every selected symbol gets the same complete research checklist.
- Every displayed figure has source, unit, market/report date and freshness status.
- Codal disclosures are linked to original issuer filings.
- All derived metrics are reproducible and unit-tested.
- Missing or conflicting data produces `not_evaluable`, not fabricated scores.
- Market closure is detected and reports are labeled as last-session analysis.
- News and macro catalysts include attribution, timestamp and relevance rationale.
- CI tests pass and on-device tests confirm actual source reachability.
- Main/reference branches remain untouched; no merge or release without explicit approval.
- No broker login, order placement, modification or cancellation.

## Research references

- TSETMC data-source discovery and observed endpoint notes: https://github.com/msmahdinejad/iran-bourse-mcp/blob/main/docs/DATA_SOURCES.md
- TSETMC/TSE gateway endpoint inventory (community-maintained; verify every endpoint independently): https://github.com/BabakEslami/tse-market-data/blob/main/ENDPOINTS.md
- Codal disclosure scope and observed read-only search/document workflow (community-maintained; Codal remains the primary publisher): https://github.com/sepehr071/codal-mcp
