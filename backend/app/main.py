from fastapi import FastAPI

from app.sources import run_connectivity_probe
from app.market_data import fetch_instrument_snapshot, validate_ins_code
from fastapi import HTTPException

app = FastAPI(
    title="SADI TRADER AI Connectivity API",
    version="0.1.0",
    description="Read-only diagnostics for public Iranian market-data sources.",
)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "sadi-trader-ai-connectivity"}


@app.get("/market/instruments/{ins_code}/snapshot")
async def instrument_snapshot(ins_code: str) -> dict:
    """Read-only current quote and order-book evidence for one TSETMC instrument."""
    try:
        return await fetch_instrument_snapshot(validate_ins_code(ins_code))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/connectivity/probe")
async def connectivity_probe() -> dict:
    """Run a live, read-only probe against configured public market sources."""
    return await run_connectivity_probe()
