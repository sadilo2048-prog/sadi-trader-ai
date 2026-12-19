# Connectivity Prototype — Acceptance Criteria

The prototype is successful only when the following can be demonstrated with repeatable tests.

## Source verification
- Identify each source as official, broker-provided, or third-party.
- Record the exact endpoint/page, access method, terms/authorization constraints, and fields obtained.
- Prefer documented and stable interfaces. Do not assume an undocumented endpoint is a supported API.

## Data integrity
Every response must expose:
- source identifier
- fetched_at timestamp (UTC, ISO 8601)
- instrument identifier where applicable
- source timestamp/market timestamp when supplied
- status: `live`, `delayed`, `stale`, `unavailable`, or `conflicting`
- error details when unavailable

Never label data as live unless the source and timestamp justify that label. Never silently fall back to fixtures or cached values.

## Minimum proof
1. Fetch a market overview from a real source.
2. Fetch at least one instrument quote/market snapshot from a real source.
3. Preserve the source timestamp and retrieval timestamp separately.
4. Detect stale or missing data.
5. Compare overlapping fields from a second source when available and flag material disagreement.
6. Include automated tests for parsing, freshness, unavailable sources, and conflicts.
7. Save a reproducible sample response with sensitive data removed.

## Agah
Agah account access is a separate capability gate. Proceed only through an official, permitted, read-only interface. If no such interface is available, document that limitation and continue using official public market sources. Never request or store the user's broker password, OTP, or session secrets.

## Exit gate
Do not start full UI development until the minimum proof above is met or a clear source-access blocker is documented with evidence and alternatives.
