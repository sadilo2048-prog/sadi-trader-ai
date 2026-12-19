"""Read-only connectivity probes for public Iranian market-data sources.

These adapters deliberately report transport and payload health only. They do
not infer that a response is real-time, complete, or suitable for trading.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from typing import Any

import httpx

USER_AGENT = "SADI-TRADER-AI/0.1 (+read-only market data connectivity test)"
TIMEOUT = httpx.Timeout(12.0, connect=6.0)


@dataclass
class SourceResult:
    source: str
    endpoint: str
    status: str
    fetched_at: str
    http_status: int | None = None
    content_type: str | None = None
    record_count: int | None = None
    payload_keys: list[str] | None = None
    error: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _record_count(payload: Any) -> int | None:
    if isinstance(payload, list):
        return len(payload)
    if isinstance(payload, dict):
        # Common API envelopes: a top-level object often wraps a list.
        for value in payload.values():
            if isinstance(value, list):
                return len(value)
        return len(payload)
    return None


async def probe_json(
    client: httpx.AsyncClient, source: str, endpoint: str
) -> SourceResult:
    fetched_at = datetime.now(timezone.utc).isoformat()
    try:
        response = await client.get(endpoint)
        content_type = response.headers.get("content-type")
        if response.status_code != 200:
            return SourceResult(
                source=source,
                endpoint=endpoint,
                status="unavailable",
                fetched_at=fetched_at,
                http_status=response.status_code,
                content_type=content_type,
                error=f"HTTP {response.status_code}",
            )
        try:
            payload = response.json()
        except ValueError:
            return SourceResult(
                source=source,
                endpoint=endpoint,
                status="invalid_payload",
                fetched_at=fetched_at,
                http_status=response.status_code,
                content_type=content_type,
                error="Response was not valid JSON",
            )
        if payload is None or payload == {} or payload == []:
            status = "empty"
        else:
            status = "reachable"
        return SourceResult(
            source=source,
            endpoint=endpoint,
            status=status,
            fetched_at=fetched_at,
            http_status=response.status_code,
            content_type=content_type,
            record_count=_record_count(payload),
            payload_keys=list(payload.keys())[:30] if isinstance(payload, dict) else None,
        )
    except httpx.TimeoutException:
        return SourceResult(
            source=source, endpoint=endpoint, status="timeout",
            fetched_at=fetched_at, error="Request timed out",
        )
    except httpx.HTTPError as exc:
        return SourceResult(
            source=source, endpoint=endpoint, status="unavailable",
            fetched_at=fetched_at, error=type(exc).__name__,
        )


async def run_connectivity_probe() -> dict[str, Any]:
    """Probe two independent market-data surfaces without broker credentials."""
    endpoints = [
        (
            "TSE gateway (undocumented public endpoint)",
            "https://webgw.tse.ir/InstrumentProvider/api/v1/MarketWatch/MarketWatchCash/fa",
        ),
        (
            "TSETMC CDN (unofficial endpoint)",
            "https://cdn.tsetmc.com/api/Index/GetIndexB1LastAll/SelectedIndexes/1",
        ),
    ]
    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/json, text/plain, */*",
    }
    async with httpx.AsyncClient(
        headers=headers, timeout=TIMEOUT, follow_redirects=True
    ) as client:
        results = [
            await probe_json(client, source, endpoint)
            for source, endpoint in endpoints
        ]

    reachable = sum(item.status == "reachable" for item in results)
    if reachable == len(results):
        overall = "reachable"
    elif reachable:
        overall = "partial"
    else:
        overall = "unavailable"
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "overall_status": overall,
        "note": (
            "Reachable means HTTP 200 with a non-empty JSON payload only. "
            "It does not prove real-time freshness, completeness, or permission "
            "for production use."
        ),
        "sources": [item.to_dict() for item in results],
    }
