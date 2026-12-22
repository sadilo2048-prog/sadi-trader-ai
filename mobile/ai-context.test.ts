import { normalizeMarketWatchRows } from "./marketwatch";
import { buildWatchlistInsights } from "./watchlist-insights";
import { buildAiMarketContext } from "./ai-context";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

const rows = normalizeMarketWatchRows([
  { lva: "فملی", lvc: "ملی صنایع مس", pdv: 110, pcl: 109, py: 100, qtj: 1200, qtc: 130000, ztt: 20, insCode: "555", insID: "IRO1FEMELI0001", cIsin: "IRO1COMPANY0001", dEven: "20261223", hEven: "09:00:00", bestLimits: [] },
  { lva: "فولاد", pdv: 210, pcl: 205, py: 200, insCode: "555", insID: "IRO1FOLAD0001", cIsin: "IRO1COMPANY0001", dEven: "20261223", hEven: "09:00:00", bestLimits: [] },
  { lva: "فملی", pdv: 111, pcl: 110, py: 100 },
]);
const insights = buildWatchlistInsights(["فملی", "فولاد", "شپنا"], rows);

const unknown = buildAiMarketContext(insights, {
  generatedAt: "2026-12-23T09:00:00.000Z",
  nowMs: Date.parse("2026-12-23T09:00:00.000Z"),
});
assert(unknown.freshness === "unknown", "Missing source timestamp must be unknown");
assert(unknown.matchedWatchlistCount === 1, "Only uniquely matched watchlist instruments may be included");
assert(unknown.ambiguousWatchlistCount === 1, "Ambiguous symbols must be counted");
assert(unknown.missingWatchlistCount === 1, "Missing symbols must be counted");
assert(unknown.instruments.length === 1 && unknown.instruments[0].symbol === "فولاد", "Ambiguous instruments must be excluded");
assert(unknown.descriptiveSummaryAllowed, "A descriptive summary can be prepared from matched snapshot data");
assert(unknown.tradeSignalsAllowed === false, "Trade signals must remain disabled");
assert(unknown.instruments[0].instrumentCode === "555", "instrument metadata should pass through for the unique matched ticker");
assert(unknown.instruments[0].instrumentId === "IRO1FOLAD0001", "instrument ID should be retained for the unique matched ticker");

const fresh = buildAiMarketContext(insights, {
  generatedAt: "2026-12-23T09:00:00.000Z",
  sourceTimestamp: "2026-12-23T08:58:00.000Z",
  nowMs: Date.parse("2026-12-23T09:00:00.000Z"),
});
assert(fresh.freshness === "fresh", "A recent source timestamp should be marked fresh");
assert(fresh.instruments[0].instrumentCode === "555", "unique instrument code should reach AI context");
assert(fresh.instruments[0].instrumentId === "IRO1FEMELI0001", "instrument ISIN should reach AI context separately from company ISIN");
assert(fresh.instruments[0].companyIsin === "IRO1COMPANY0001", "company ISIN should be retained as separate metadata");
assert(fresh.instruments[0].sourceTimestampStatus === "candidate_unverified", "raw source event timestamp remains explicitly unverified");
assert(fresh.instruments[0].orderBookCandidateKeys.includes("bestLimits"), "possible order book fields should reach context as unverified key inventory");

const stale = buildAiMarketContext(insights, {
  generatedAt: "2026-12-23T09:00:00.000Z",
  sourceTimestamp: "2026-12-23T08:50:00.000Z",
  nowMs: Date.parse("2026-12-23T09:00:00.000Z"),
});
assert(stale.freshness === "stale", "An old source timestamp should be marked stale");
assert(stale.tradeSignalsAllowed === false, "Stale data must never enable trade signals");

console.log("AI market context tests passed");
