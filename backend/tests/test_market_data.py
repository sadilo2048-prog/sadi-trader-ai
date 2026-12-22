import httpx
import pytest

from app.market_data import fetch_instrument_snapshot, validate_ins_code


@pytest.mark.asyncio
async def test_snapshot_normalizes_quote_and_order_book_without_enabling_signals():
    async def handler(request):
        if request.url.path.endswith("/ClosingPrice/GetClosingPriceInfo/12345"):
            return httpx.Response(200, json={"closingPriceInfo": {
                "insCode": "12345",
                "instrumentID": "IRO1TEST0001",
                "cIsin": "IRO1COMPANY0001",
                "lVal18AFC": "تست",
                "pDrCotVal": 1010,
                "pClosing": 1000,
                "priceFirst": 990,
                "priceYesterday": 980,
                "priceMin": 970,
                "priceMax": 1020,
                "qTotTran5J": 5000,
                "qTotCap": 5000000,
                "zTotTran": 50,
                "dEven": 20261223,
                "hEven": 93105,
            }})
        if request.url.path.endswith("/BestLimits/12345"):
            return httpx.Response(200, json={"bestLimits": [
                {"number": 1, "zd": 3, "qd": 1000, "pd": 1000, "po": 1010, "qo": 900, "zo": 2},
                {"number": 2, "zd": 4, "qd": 2000, "pd": 990, "po": 1020, "qo": 1200, "zo": 3},
            ]})
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await fetch_instrument_snapshot("12345", client)

    assert result["quote"]["status"] == "reachable"
    assert result["quote"]["identity_status"] == "matched"
    assert result["quote"]["last"] == 1010
    assert result["quote"]["source_timestamp"]["status"] == "candidate_unverified"
    assert result["quote"]["source_timestamp"]["value"].endswith("+03:30")
    assert result["order_book"]["status"] == "reachable"
    assert len(result["order_book"]["levels"]) == 2
    assert result["order_book"]["levels"][0]["buy_price"] == 1000
    assert result["order_book"]["levels"][0]["sell_price"] == 1010
    assert result["trade_signals_allowed"] is False
    assert result["read_only"] is True


@pytest.mark.asyncio
async def test_snapshot_handles_empty_order_book_outside_market_hours():
    async def handler(request):
        if "GetClosingPriceInfo" in request.url.path:
            return httpx.Response(200, json={"closingPriceInfo": {"insCode": "12345", "pDrCotVal": 10}})
        return httpx.Response(200, json={"bestLimits": []})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await fetch_instrument_snapshot("12345", client)

    assert result["quote"]["status"] == "reachable"
    assert result["order_book"]["status"] == "empty"
    assert result["order_book"]["levels"] == []


@pytest.mark.asyncio
async def test_snapshot_rejects_mismatched_instrument_code():
    async def handler(request):
        if "GetClosingPriceInfo" in request.url.path:
            return httpx.Response(200, json={"closingPriceInfo": {"insCode": "99999", "pDrCotVal": 10}})
        return httpx.Response(200, json={"bestLimits": []})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await fetch_instrument_snapshot("12345", client)

    assert result["quote"]["status"] == "identity_mismatch"
    assert result["quote"]["identity_status"] == "mismatch"
    assert result["trade_signals_allowed"] is False


def test_invalid_instrument_codes_are_rejected():
    for value in ("", "123;drop", "../123", "123abc", "-123"):
        with pytest.raises(ValueError):
            validate_ins_code(value)
