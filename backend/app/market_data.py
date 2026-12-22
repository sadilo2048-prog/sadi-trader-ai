"""Read-only, evidence-preserving TSETMC instrument snapshot adapter.

The public CDN endpoints are unofficial/undocumented. Parsed fields and event
timestamps remain explicitly unverified until validated against live samples.
"""
from __future__ import annotations

import asyncio
import re
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx

BASE_URL = "https://cdn.tsetmc.com/api"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (compatible; SADI-TRADER-AI/0.1; read-only)",
    "Accept": "application/json, text/plain, */*",
    "Referer": "https://www.tsetmc.com/",
}
TIMEOUT = httpx.Timeout(12.0, connect=6.0)


def validate_ins_code(value: str) -> str:
    code = str(value).strip()
    if not re.fullmatch(r"\d{1,20}", code):
        raise ValueError("insCode must contain 1 to 20 digits")
    return code


def _number(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value) if value == value and abs(value) != float("inf") else None
    if isinstance(value, str):
        normalized = value.replace(",", "").replace("٬", "").strip()
        if not normalized or normalized in {"-", "—"}:
            return None
        try:
            result = float(normalized)
            return result if result == result and abs(result) != float("inf") else None
        except ValueError:
            return None
    return None


def _timestamp_candidate(row: dict[str, Any]) -> dict[str, str | None]:
    raw_date = re.sub(r"\D", "", str(row.get("dEven") or ""))
    raw_time = re.sub(r"\D", "", str(row.get("hEven") or "")).zfill(6)
    if not raw_date and not row.get("hEven"):
        return {"value": None, "status": "not_provided"}
    if not re.fullmatch(r"\d{8}", raw_date) or not row.get("hEven"):
        return {"value": None, "status": "invalid"}
    try:
        dt = datetime.strptime(raw_date + raw_time, "%Y%m%d%H%M%S")
    except ValueError:
        return {"value": None, "status": "invalid"}
    return {
        "value": dt.replace(tzinfo=timezone(timedelta(hours=3, minutes=30))).isoformat(),
        "status": "candidate_unverified",
    }


def _unwrap(payload: Any, key: str) -> Any:
    if isinstance(payload, dict):
        return payload.get(key)
    return None


def _field(row: dict[str, Any], *names: str) -> float | None:
    for name in names:
        value = _number(row.get(name))
        if value is not None:
            return value
    return None


def _normalize_quote(payload: Any, requested_code: str) -> dict[str, Any]:
    row = _unwrap(payload, "closingPriceInfo")
    if not isinstance(row, dict):
        return {"status": "schema_unrecognized", "fields": list(payload)[:30] if isinstance(payload, dict) else []}
    actual_code = str(row.get("insCode") or "").strip() or None
    identity_status = "not_echoed" if actual_code is None else (
        "matched" if actual_code == requested_code else "mismatch"
    )
    return {
        "status": "reachable",
        "identity_status": identity_status,
        "requested_ins_code": requested_code,
        "returned_ins_code": actual_code,
        "instrument_id": str(row.get("instrumentID") or row.get("insID") or "").strip() or None,
        "company_isin": str(row.get("cIsin") or "").strip() or None,
        "symbol": str(row.get("lVal18AFC") or "").strip() or None,
        "last": _field(row, "pDrCotVal", "pdv"),
        "close": _field(row, "pClosing", "pcl"),
        "open": _field(row, "priceFirst", "pf"),
        "yesterday": _field(row, "priceYesterday", "py"),
        "low": _field(row, "priceMin", "pmn"),
        "high": _field(row, "priceMax", "pmx"),
        "volume": _field(row, "qTotTran5J", "qtj"),
        "turnover": _field(row, "qTotCap", "qtc"),
        "trade_count": _field(row, "zTotTran", "ztt"),
        "source_timestamp": _timestamp_candidate(row),
        "raw_field_names": sorted(row.keys())[:80],
    }


def _normalize_order_book(payload: Any) -> dict[str, Any]:
    rows = _unwrap(payload, "bestLimits")
    if not isinstance(rows, list):
        return {"status": "schema_unrecognized", "levels": [], "raw_field_names": []}
    if not rows:
        return {"status": "empty", "levels": [], "raw_field_names": []}
    levels: list[dict[str, Any]] = []
    observed: set[str] = set()
    for item in rows:
        if not isinstance(item, dict):
            continue
        observed.update(item.keys())
        levels.append({
            "level": _number(item.get("number")),
            "buy_count": _field(item, "zd", "zOrdMeDem"),
            "buy_volume": _field(item, "qd", "qTitMeDem"),
            "buy_price": _field(item, "pd", "pMeDem"),
            "sell_price": _field(item, "po", "pMeOf"),
            "sell_volume": _field(item, "qo", "qTitMeOf"),
            "sell_count": _field(item, "zo", "zOrdMeOf"),
        })
    usable = any(
        level[key] is not None
        for level in levels
        for key in ("buy_price", "buy_volume", "sell_price", "sell_volume")
    )
    return {
        "status": "reachable" if usable else "schema_unrecognized",
        "levels": levels if usable else [],
        "raw_field_names": sorted(observed)[:80],
    }


async def _fetch_json(
    client: httpx.AsyncClient, endpoint: str
) -> dict[str, Any]:
    fetched_at = datetime.now(timezone.utc).isoformat()
    try:
        response = await client.get(endpoint)
        if response.status_code != 200:
            return {
                "status": "unavailable",
                "http_status": response.status_code,
                "fetched_at": fetched_at,
                "error": f"HTTP {response.status_code}",
            }
        try:
            payload = response.json()
        except ValueError:
            return {
                "status": "invalid_payload",
                "http_status": response.status_code,
                "fetched_at": fetched_at,
                "error": "Response was not valid JSON",
            }
        return {
            "status": "received",
            "http_status": response.status_code,
            "fetched_at": fetched_at,
            "payload": payload,
        }
    except httpx.TimeoutException:
        return {"status": "timeout", "fetched_at": fetched_at, "error": "Request timed out"}
    except httpx.HTTPError as exc:
        return {"status": "unavailable", "fetched_at": fetched_at, "error": type(exc).__name__}


async def fetch_instrument_snapshot(
    ins_code: str, client: httpx.AsyncClient | None = None
) -> dict[str, Any]:
    code = validate_ins_code(ins_code)
    owns_client = client is None
    if client is None:
        client = httpx.AsyncClient(headers=HEADERS, timeout=TIMEOUT, follow_redirects=True)
    try:
        quote_url = f"{BASE_URL}/ClosingPrice/GetClosingPriceInfo/{code}"
        book_url = f"{BASE_URL}/BestLimits/{code}"
        quote_result, book_result = await asyncio.gather(
            _fetch_json(client, quote_url),
            _fetch_json(client, book_url),
        )
        quote_payload = quote_result.pop("payload", None)
        book_payload = book_result.pop("payload", None)
        quote = _normalize_quote(quote_payload, code) if quote_result["status"] == "received" else {
            "status": quote_result["status"]
        }
        order_book = _normalize_order_book(book_payload) if book_result["status"] == "received" else {
            "status": book_result["status"], "levels": [], "raw_field_names": []
        }
        if quote.get("identity_status") == "mismatch":
            quote["status"] = "identity_mismatch"
        return {
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "source": "TSETMC CDN (unofficial public endpoints)",
            "qualification": "unverified_schema_and_entitlement",
            "read_only": True,
            "ins_code": code,
            "quote_transport": quote_result,
            "order_book_transport": book_result,
            "quote": quote,
            "order_book": order_book,
            "trade_signals_allowed": False,
            "notes": [
                "HTTP success does not prove that the payload is current, complete, or licensed for production use.",
                "Phone/server receive time is not a source timestamp.",
                "dEven/hEven, when present, is only a candidate timestamp until independently verified.",
                "No trade signal is generated by this endpoint.",
            ],
        }
    finally:
        if owns_client:
            await client.aclose()
