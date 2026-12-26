# Public Data Source Register — On-device Prototype

Last reviewed: 2026-12-26

| Source | Intended use | Access model | Important limitation |
|---|---|---|---|
| TSETMC public CDN | Full MarketWatch, quotes, order book, daily history and client-type observations | Direct read-only requests from Android; no app API key | Community-observed/undocumented endpoints; schema, availability, timestamps and access conditions are not guaranteed |
| TSE public gateway | Independent market-watch comparison and diagnostics | Direct read-only requests from Android | Public endpoint observed; not documented as a stable public API; may be unavailable outside Iran |
| Codal | Issuer disclosures and financial reports | Public search and disclosure pages fetched directly by the app | Rate limits, access restrictions or CAPTCHA may apply; absence of a result is not proof of no disclosure |
| Agah | User-guided capture of visible portfolio pages | Read-only browser capture after the user opens a page and taps the capture action | Not a public account API or full automatic account scan; no credential/OTP/cookie extraction |

## Runtime policy

- Public market-data requests originate from the user's phone, not a SADI server or GitHub Actions runner.
- No paid market-data API key, SADI backend URL or hosted database is required for this public-data path.
- Parsing, normalization, duplicate handling, calculations and optional offline AI interpretation run on the device.
- GitHub Actions is reserved for tests, typechecking and APK builds. Live connectivity probes and scheduled sampling workflows are not part of the current prototype branch.

## Timestamp and evidence policy

- Device receive time is metadata only and must not be used as source time.
- TSETMC dEven/hEven values are candidate_unverified until their meaning and accuracy are independently validated.
- No source timestamp is currently considered verified for all market-watch rows.
- A successful HTTP response does not prove freshness, completeness, market-wide coverage, licensing or tradability.
- Different instrument IDs sharing a ticker are retained as separate records and flagged as ambiguous.

## Required device validation

1. Install the prototype APK and run the direct MarketWatch refresh from the phone.
2. Send the generated diagnostic report from the phone to inspect actual response shape and coverage.
3. Repeat on an Iranian network during an open market session and compare multiple snapshots.
4. Verify source event-time semantics independently before promoting any freshness status.
5. Keep signal generation blocked while freshness, identity or required market evidence is missing.
