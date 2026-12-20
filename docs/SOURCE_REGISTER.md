# Public Data Source Register — Initial Prototype

Last reviewed: 2026-12-20

| Source | Intended use | Interface status | Important limitation |
|---|---|---|---|
| TSE website gateway `webgw.tse.ir` | Market watch and instrument data | Public endpoint observed; endpoint is not documented as a stable public API | Must verify availability, response schema and timestamps in CI; no SLA assumed |
| TSETMC CDN `cdn.tsetmc.com` | Indices, quotes, historical data and experimental full market watch | Community-documented endpoints; unofficial/undocumented | Can change, return empty or block requests; schema and timestamps require live validation |
| Codal search | Issuer disclosures and financial reports | Public website search interface; no documented public API found | Rate limits/CAPTCHA may apply; implement conservatively in a later step |
| Agah | Broker research and, separately, personal account context | No documented public account API verified | Do not collect credentials or use undocumented account sessions; public research data is not a portfolio connection |

## Prototype endpoints
- TSE gateway market watch: `https://webgw.tse.ir/InstrumentProvider/api/v1/MarketWatch/MarketWatchCash/fa`
- TSETMC selected Tehran indices: `https://cdn.tsetmc.com/api/Index/GetIndexB1LastAll/SelectedIndexes/1`
- TSETMC experimental full market watch: `https://cdn.tsetmc.com/api/ClosingPrice/GetMarketWatch` (query parameters in `mobile/App.tsx`; response key expected as `marketwatch`, not yet live-validated from the app network)

These are diagnostic endpoints, not yet approved production integrations. A successful HTTP response alone is not proof of freshness or completeness.

## Required next checks
1. Run the GitHub Actions workflow manually.
2. Save its JSON output and inspect actual response keys and timestamp fields.
3. Capture the full-market-watch raw response and validate its actual schema on the user's phone. The observed response uses lva (short symbol), lvc (description), pDrCotVal (last traded price), pClosing (closing price), pf (first price), py (yesterday), pmn/pmx (low/high), and dEven/hEven (date/time candidates). Treat zero prices as unavailable; dEven=0 does not provide a date.
4. Confirm which fields represent source trade date/time; never use local receive time as source time.
5. Determine whether source timestamps permit a defensible live/delayed/stale classification.
6. Probe from an Iranian network if GitHub-hosted runners are blocked or return 403.
