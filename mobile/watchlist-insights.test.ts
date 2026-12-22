import { normalizeMarketWatchRows } from "./marketwatch";
import { buildWatchlistInsights } from "./watchlist-insights";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

const rows = normalizeMarketWatchRows([
  { lva: "فملی", pdv: 105, pcl: 104, py: 100, qtj: 2000, qtc: 210000 },
  { lva: "فولاد", pdv: 0, pcl: 0, py: 0 },
  { lva: "فملی", pdv: 106, pcl: 105, py: 100 },
]);

const insights = buildWatchlistInsights(["فملی", "فولاد", "شپنا"], rows);
assert(insights[0].status === "ambiguous", "Duplicate market rows must not be linked to a watchlist symbol");
assert(insights[0].row === null, "Ambiguous rows must not expose a potentially wrong price");
assert(insights[1].status === "matched", "A unique symbol should be linked");
assert(insights[1].row?.last === null, "Zero prices must remain unavailable");
assert(insights[1].changePct === null, "Missing prices must not produce a percentage change");
assert(insights[2].status === "missing", "Symbols absent from the snapshot should be marked missing");

const uniqueRows = normalizeMarketWatchRows([
  { lva: "فملی", pdv: 110, pcl: 109, py: 100 },
]);
const unique = buildWatchlistInsights(["فملی"], uniqueRows)[0];
assert(unique.status === "matched", "A unique market row should be matched");
assert(unique.changePct === 10, "Daily change should be calculated against the prior close");

console.log("Watchlist insights tests passed");
