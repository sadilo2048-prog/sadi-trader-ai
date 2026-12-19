from fastapi import FastAPI

from app.sources import run_connectivity_probe

app = FastAPI(
    title="SADI TRADER AI Connectivity API",
    version="0.1.0",
    description="Read-only diagnostics for public Iranian market-data sources.",
)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "sadi-trader-ai-connectivity"}


@app.get("/connectivity/probe")
async def connectivity_probe() -> dict:
    """Run a live, read-only probe against configured public market sources."""
    return await run_connectivity_probe()
