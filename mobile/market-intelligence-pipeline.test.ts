import { collectIntegratedMarketIntelligence } from "./market-intelligence-pipeline";
import type { MarketSnapshot } from "./market-data-pipeline";
import type { MarketWatchNormalizedRow } from "./marketwatch";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
const row = (symbol: string, instrumentCode: string): MarketWatchNormalizedRow =>
  ({ symbol, instrumentCode } as MarketWatchNormalizedRow);
const snapshot = {
  status: "ready", source: "TSETMC public CDN", endpoint: "https://cdn.tsetmc.com/test",
  requestStartedAt: "2026-12-30T08:00:00.000Z", receivedAt: "2026-12-30T08:00:01.000Z",
  durationMs: 1000, httpStatus: 200, recordCount: 2, symbolCount: 2,
  exactDuplicateRowsRemoved: 0, ambiguousSymbolGroups: 0,
  timestampEvidence: { candidateUnverified: 2, invalid: 0, missing: 0, verified: 0 },
  rows: [row("فملی", "123"), row("وبملت", "456")],
  tradeSignalsAllowed: false, error: null, qualityNotes: [],
} as unknown as MarketSnapshot;

async function main() {
  const calls: string[] = [];
  const result = await collectIntegratedMarketIntelligence(
    ["فملی", "وبملت", "فملی"],
    [row("فملی", "123"), row("وبملت", "456")],
    {
      fetchMarket: async () => snapshot,
      fetchTsetmc: async (code) => {
        calls.push("t:" + code);
        return { status: "ready" } as never;
      },
      searchCodal: async (symbol) => {
        calls.push("c:" + symbol);
        return { status: "ok", symbol, letters: [], total: 0 } as never;
      },
      readCodal: async () => null,
      now: (() => { let n = 0; return () => new Date(Date.UTC(2026, 11, 30, 8, 0, n++)); })(),
    },
  );
  assert(result.symbols.length === 2, "duplicate watchlist symbols must be removed");
  assert(result.symbols[0].instrumentCode === "123", "symbol must map to its instrument code");
  assert(result.symbols.every((item) => item.tsetmc?.status === "ready"), "TSETMC evidence should be retained");
  assert(calls.join(",") === "t:123,c:فملی,t:456,c:وبملت", "source calls should be sequential and predictable");
  assert(result.status === "ready", "complete source success should be ready");

  const ambiguous = await collectIntegratedMarketIntelligence(
    ["فملی"],
    [row("فملی", "123"), row("فملی", "999")],
    {
      fetchMarket: async () => ({ ...snapshot, rows: [row("فملی", "123"), row("فملی", "999")], recordCount: 2, symbolCount: 2 }) as MarketSnapshot,
      fetchTsetmc: async () => { throw new Error("must not be called for ambiguous identity"); },
      searchCodal: async (symbol) => ({ status: "ok", symbol, letters: [], total: 0 } as never),
      readCodal: async () => null,
      now: () => new Date("2026-12-30T08:00:00.000Z"),
    },
  );
  assert(ambiguous.symbols[0].tsetmc === null, "ambiguous symbol must block TSETMC request");
  assert(ambiguous.symbols[0].errors.some((item) => item.includes("مبهم")), "ambiguity must be disclosed");
  console.log("Integrated market intelligence tests passed.");
}
void main();
