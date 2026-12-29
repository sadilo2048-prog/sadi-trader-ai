import { assessTradingOpportunity, filterMarketAttention, rankMarketAttention } from "./market-radar";
import "./opportunity-engine.test"; // Keep opportunity scoring in the CI test path.
import { normalizeMarketWatchRows } from "./marketwatch";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

const rows = normalizeMarketWatchRows([
  { lva: "فملی", pdv: 110, pcl: 109, py: 100, qtj: 3000, qtc: 330000, ztt: 80 },
  { lva: "خودرو", pdv: 98, pcl: 99, py: 100, qtj: 1000, qtc: 99000, ztt: 30 },
  { lva: "نمادکم‌داده", pdv: 101, py: 100 },
]);
const ranked = rankMarketAttention(rows);
assert(ranked[0].row.symbol === "فملی", "higher cross-sectional activity should rank first");
assert(ranked[0].score !== null && ranked[0].rank === 1, "attention rank should be provisional and numbered");
assert(ranked[0].evidence === "provisional", "snapshot-only attention must be explicitly provisional");
assert(ranked.find((item) => item.row.symbol === "نمادکم‌داده")?.score === null, "one metric is insufficient for an attention score");

const tiedRows = normalizeMarketWatchRows([
  { lva: "نماد-الف", pdv: 105, pcl: 105, py: 100, qtj: 500, qtc: 52500, ztt: 20 },
  { lva: "نماد-ب", pdv: 105, pcl: 105, py: 100, qtj: 500, qtc: 52500, ztt: 20 },
  { lva: "نماد-ج", pdv: 105, pcl: 105, py: 100, qtj: 500, qtc: 52500, ztt: 20 },
]);
const tiedRanked = rankMarketAttention(tiedRows);
assert(tiedRanked.every((item) => item.score === 50), "equal values must retain the midpoint percentile score");
assert(tiedRanked.every((item) => item.reasons.length === 1), "equal values must not be mislabeled as top-percentile activity");
assert(filterMarketAttention(ranked, "gainers").every((item) => (item.dailyChangePct ?? 0) > 0), "gainers filter should only include positive daily changes");
assert(filterMarketAttention(ranked, "losers").every((item) => (item.dailyChangePct ?? 0) < 0), "losers filter should only include negative daily changes");

const blocked = assessTradingOpportunity({
  freshness: "unknown",
  hasIntradayCandles: false,
  hasOrderBook: false,
  spreadPct: null,
  liquidityScore: null,
  relativeVolumeScore: null,
  momentumScore: null,
  orderFlowScore: null,
  tradableRangeScore: null,
  marketContextScore: null,
});
assert(blocked.status === "blocked" && blocked.score === null, "missing market evidence must block opportunity scoring");
assert(blocked.missing.length >= 5, "blocked assessment should explain missing evidence");

const complete = assessTradingOpportunity({
  freshness: "verified_recent",
  hasIntradayCandles: true,
  hasOrderBook: true,
  spreadPct: 0.2,
  liquidityScore: 80,
  relativeVolumeScore: 70,
  momentumScore: 60,
  orderFlowScore: 50,
  tradableRangeScore: 90,
  marketContextScore: 80,
});
assert(complete.status === "assessable" && complete.score === 70.5, "verified opportunity components should use the documented weighted formula");
console.log("Market radar tests passed");
