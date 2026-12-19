# Public Data Source Register — Initial Prototype

Last reviewed: 2026-12-20

| Source | Intended use | Interface status | Important limitation |
|---|---|---|---|
| TSE website gateway `webgw.tse.ir` | Market watch and instrument data | Public endpoint observed; endpoint is not documented as a stable public API | Must verify availability, response schema and timestamps in CI; no SLA assumed |
| TSETMC CDN `cdn.tsetmc.com` | Indices, quotes and historical market data | Community-documented endpoints; unofficial/undocumented | Can change or block requests; must label as unofficial |
| Codal search | Issuer disclosures and financial reports | Public website search interface; no documented public API found | Rate limits/CAPTCHA may apply; implement conservatively in a later step |
| Agah | Broker research and, separately, personal account context | No documented public account API verified | Do not collect credentials or use undocumented account sessions; public research data is not a portfolio connection |

## Prototype endpoints
- TSE gateway market watch: `https://webgw.tse.ir/InstrumentProvider/api/v1/MarketWatch/MarketWatchCash/fa`
- TSETMC selected Tehran indices: `https://cdn.tsetmc.com/api/Index/GetIndexB1LastAll/SelectedIndexes/1`

These are diagnostic endpoints, not yet approved production integrations. A successful HTTP response alone is not proof of freshness or completeness.

## Required next checks
1. Run the GitHub Actions workflow manually.
2. Save its JSON output and inspect actual response keys and timestamp fields.
3. Add schema-aware parsing only after observing real responses.
4. Determine whether source market timestamps permit a defensible live/delayed/stale classification.
5. Probe from an Iranian network if GitHub-hosted runners are blocked or return 403.
