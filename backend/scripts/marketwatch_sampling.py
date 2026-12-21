"""Five-minute, read-only paired sampling of TSE and TSETMC MarketWatch endpoints.

Samples are taken at t=0, 60, ..., 300 seconds (six rounds, five intervals).
The same deterministic set of 20 unambiguous common symbols is retained for
all rounds. Retrieval timestamps are recorded separately for each endpoint.
No broker credentials or trading actions are used. The workflow is path-filtered
so unrelated experimental changes do not launch another five-minute sample.
"""
from __future__ import annotations

import asyncio
import json
import time
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

TSE_URL = "https://webgw.tse.ir/InstrumentProvider/api/v1/MarketWatch/MarketWatchCash/fa"
TSETMC_URL = (
    "https://cdn.tsetmc.com/api/ClosingPrice/GetMarketWatch"
    "?market=0&industrialGroup=&paperTypes%5B0%5D=1&paperTypes%5B1%5D=2"
    "&paperTypes%5B2%5D=3&paperTypes%5B3%5D=4&paperTypes%5B4%5D=5"
    "&paperTypes%5B5%5D=6&paperTypes%5B6%5D=7&paperTypes%5B7%5D=8"
    "&paperTypes%5B8%5D=9&showTraded=false&withBestLimits=false&hEven=0&RefID=0"
)
USER_AGENT = "SADI-TRADER-AI/0.1 (read-only paired data sampling)"
INTERVAL_SECONDS = 60
SAMPLE_ROUNDS = 6  # t=0 through t=300 seconds
SYMBOL_LIMIT = 20
OUTPUT = Path("marketwatch-sampling.json")
DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def normalize_symbol(value: Any) -> str:
    text = unicodedata.normalize("NFKC", str(value or "")).translate(DIGITS)
    text = text.replace("ي", "ی").replace("ى", "ی").replace("ك", "ک")
    text = text.replace("ۀ", "ه").replace("ة", "ه")
    return "".join(ch for ch in text.lower() if not ch.isspace() and ch not in "\u200c\u200d._-")


def rows_from(payload: Any) -> list[dict[str, Any]]:
    if isinstance(payload, list):
        return [row for row in payload if isinstance(row, dict)]
    if isinstance(payload, dict):
        for value in payload.values():
            if isinstance(value, list):
                return [row for row in value if isinstance(row, dict)]
        return [payload]
    return []


def scalar(value: Any) -> Any:
    if isinstance(value, dict):
        return value.get("value")
    return value


def unique_symbol_map(rows: list[dict[str, Any]], field: str) -> dict[str, dict[str, Any]]:
    grouped: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        key = normalize_symbol(row.get(field))
        if key:
            grouped.setdefault(key, []).append(row)
    return {key: values[0] for key, values in grouped.items() if len(values) == 1}


async def fetch_json(client: httpx.AsyncClient, source: str, url: str) -> dict[str, Any]:
    started_at = utc_now()
    start = time.perf_counter()
    result: dict[str, Any] = {
        "source": source,
        "request_started_at_utc": started_at,
        "endpoint": url,
    }
    try:
        response = await client.get(url)
        result.update({
            "fetched_at_utc": utc_now(),
            "response_ms": round((time.perf_counter() - start) * 1000, 2),
            "http_status": response.status_code,
            "content_type": response.headers.get("content-type"),
        })
        if response.status_code != 200:
            result.update({"status": "http_error", "error": f"HTTP {response.status_code}", "rows": []})
            return result
        try:
            payload = response.json()
        except ValueError:
            result.update({"status": "invalid_json", "error": "Response was not valid JSON", "rows": []})
            return result
        rows = rows_from(payload)
        result.update({
            "status": "ok" if rows else "empty",
            "record_count": len(rows),
            "rows": rows,
        })
        return result
    except httpx.TimeoutException:
        result.update({
            "fetched_at_utc": utc_now(),
            "response_ms": round((time.perf_counter() - start) * 1000, 2),
            "status": "timeout",
            "error": "Request timed out",
            "rows": [],
        })
        return result
    except httpx.HTTPError as exc:
        result.update({
            "fetched_at_utc": utc_now(),
            "response_ms": round((time.perf_counter() - start) * 1000, 2),
            "status": "network_error",
            "error": type(exc).__name__,
            "rows": [],
        })
        return result


def select_symbols(tse_rows: list[dict[str, Any]], market_rows: list[dict[str, Any]]) -> list[str]:
    tse = unique_symbol_map(tse_rows, "instrumentName")
    market = unique_symbol_map(market_rows, "lva")
    return sorted(set(tse).intersection(market))[:SYMBOL_LIMIT]


def project_row(row: dict[str, Any], source: str) -> dict[str, Any]:
    if source == "TSE":
        fields = {
            "last": "lastPrice",
            "close": "closingPrice",
            "volume": "tradeVolume",
            "turnover": "tradeValue",
            "trade_count": "tradeCount",
        }
    else:
        fields = {
            "last": "pdv",
            "close": "pcl",
            "volume": "qtj",
            "turnover": "qtc",
            "trade_count": "ztt",
        }
    projected: dict[str, Any] = {}
    for normalized, original in fields.items():
        raw = row.get(original)
        projected[normalized] = {"raw": raw, "value": scalar(raw)}
    return projected


async def run() -> dict[str, Any]:
    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/json, text/plain, */*",
        "Cache-Control": "no-cache",
        "Pragma": "no-cache",
    }
    timeout = httpx.Timeout(15.0, connect=8.0)
    async with httpx.AsyncClient(
        headers=headers, timeout=timeout, follow_redirects=True
    ) as client:
        first_tse, first_market = await asyncio.gather(
            fetch_json(client, "TSE", TSE_URL),
            fetch_json(client, "TSETMC_MarketWatch", TSETMC_URL),
        )
        symbols = select_symbols(first_tse["rows"], first_market["rows"])
        if len(symbols) < SYMBOL_LIMIT:
            return {
                "test": "paired_marketwatch_sampling",
                "status": "selection_failed",
                "generated_at_utc": utc_now(),
                "required_symbols": SYMBOL_LIMIT,
                "selected_symbols": symbols,
                "error": (
                    f"Only {len(symbols)} unambiguous common symbols found; "
                    f"need {SYMBOL_LIMIT}."
                ),
                "sources": [
                    {key: value for key, value in first_tse.items() if key != "rows"},
                    {key: value for key, value in first_market.items() if key != "rows"},
                ],
                "snapshots": [],
            }

        snapshots: list[dict[str, Any]] = []
        first_round_started = time.monotonic()
        current_pair = (first_tse, first_market)
        for round_index in range(SAMPLE_ROUNDS):
            if round_index > 0:
                target = first_round_started + round_index * INTERVAL_SECONDS
                await asyncio.sleep(max(0.0, target - time.monotonic()))
                current_pair = await asyncio.gather(
                    fetch_json(client, "TSE", TSE_URL),
                    fetch_json(client, "TSETMC_MarketWatch", TSETMC_URL),
                )
            tse_result, market_result = current_pair
            tse_map = unique_symbol_map(tse_result["rows"], "instrumentName")
            market_map = unique_symbol_map(market_result["rows"], "lva")
            symbol_records = []
            for symbol in symbols:
                left = tse_map.get(symbol)
                right = market_map.get(symbol)
                symbol_records.append({
                    "normalized_symbol": symbol,
                    "tse": project_row(left, "TSE") if left else None,
                    "tsetmc": project_row(right, "TSETMC") if right else None,
                    "present_in_tse": left is not None,
                    "present_in_tsetmc": right is not None,
                })
            snapshots.append({
                "round": round_index + 1,
                "scheduled_offset_seconds": round_index * INTERVAL_SECONDS,
                "pair_collected_at_utc": utc_now(),
                "sources": [
                    {key: value for key, value in tse_result.items() if key != "rows"},
                    {key: value for key, value in market_result.items() if key != "rows"},
                ],
                "symbols": symbol_records,
            })

    return {
        "test": "paired_marketwatch_sampling",
        "status": "completed",
        "generated_at_utc": utc_now(),
        "duration_seconds": (SAMPLE_ROUNDS - 1) * INTERVAL_SECONDS,
        "interval_seconds": INTERVAL_SECONDS,
        "rounds": SAMPLE_ROUNDS,
        "symbol_limit": SYMBOL_LIMIT,
        "symbols_fixed_for_entire_run": symbols,
        "interpretation": (
            "Retrieval timestamps measure when this runner received each response. "
            "They are not source-provided per-instrument timestamps. Differences "
            "between sources do not by themselves prove either source is wrong."
        ),
        "snapshots": snapshots,
    }


if __name__ == "__main__":
    report = asyncio.run(run())
    OUTPUT.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({
        "status": report.get("status", "unknown"),
        "output": str(OUTPUT),
        "rounds": report.get("rounds", 0),
        "symbols": report.get("symbols_fixed_for_entire_run", report.get("selected_symbols", [])),
        "duration_seconds": report.get("duration_seconds", 0),
        "error": report.get("error"),
    }, ensure_ascii=False, indent=2))
    if report.get("status") != "completed":
        raise SystemExit(2)
