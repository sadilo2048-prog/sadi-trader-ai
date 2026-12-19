import httpx
import pytest

from app.sources import probe_json


@pytest.mark.asyncio
async def test_probe_reports_non_empty_json_as_reachable():
    async def handler(request):
        return httpx.Response(200, json={"items": [{"symbol": "TEST"}]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await probe_json(client, "test-source", "https://example.test/data")

    assert result.status == "reachable"
    assert result.http_status == 200
    assert result.record_count == 1
    assert result.error is None


@pytest.mark.asyncio
async def test_probe_reports_empty_json_as_empty():
    async def handler(request):
        return httpx.Response(200, json=[])

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await probe_json(client, "test-source", "https://example.test/data")

    assert result.status == "empty"
    assert result.record_count == 0


@pytest.mark.asyncio
async def test_probe_reports_http_error_as_unavailable():
    async def handler(request):
        return httpx.Response(403, text="Forbidden")

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await probe_json(client, "test-source", "https://example.test/data")

    assert result.status == "unavailable"
    assert result.http_status == 403


@pytest.mark.asyncio
async def test_probe_reports_invalid_json():
    async def handler(request):
        return httpx.Response(200, text="not-json")

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await probe_json(client, "test-source", "https://example.test/data")

    assert result.status == "invalid_payload"
