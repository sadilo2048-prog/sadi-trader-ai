import { buildOpportunityResearch, buildOpportunityResearchReport } from "./opportunity-engine";
import { normalizeMarketWatchRows } from "./marketwatch";
import { buildSymbolObservation } from "./fmli-monitor";

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const universe = normalizeMarketWatchRows([
  { lva: "فملی", pdv: 110, pcl: 109, py: 100, pmn: 98, pmx: 112, qtj: 9000, qtc: 990000, ztt: 100, insCode: "1001" },
  { lva: "وبملت", pdv: 102, pcl: 101, py: 100, pmn: 99, pmx: 103, qtj: 4000, qtc: 408000, ztt: 60, insCode: "1002" },
  { lva: "نوری", pdv: 95, pcl: 96, py: 100, pmn: 92, pmx: 101, qtj: 2000, qtc: 190000, ztt: 30, insCode: "1003" },
  { lva: "کم‌داده", pdv: 101, py: 100 },
]);
const fmlHistory = [
  buildSymbolObservation(universe, "فملی", "2026-12-29T06:00:00.000Z"),
  buildSymbolObservation(universe, "فملی", "2026-12-29T06:05:00.000Z"),
].filter((item) => item !== null);
const ranked = buildOpportunityResearch([
  { symbol: "فملی", row: null, history: fmlHistory },
  { symbol: "وبملت", row: null, history: [] },
  { symbol: "نوری", row: null, history: [] },
], universe);
assert(ranked.length === 3, "all selected symbols must be included");
assert(ranked.every((item) => item.status === "ranked" || item.status === "insufficient"), "each selected symbol should have an explicit assessment");
assert(ranked[0].symbol === "فملی", "stronger relative liquidity/activity and positive daily momentum should rank ahead");
assert(ranked[0].researchPriorityScore !== null && ranked[0].rank === 1, "ranked symbols should receive a numeric research-priority score");
assert(ranked[0].tradeAssessment.status === "blocked" && ranked[0].tradeAssessment.score === null, "research score must never silently become a trade signal");
assert(ranked[0].limitations.some((note) => note.includes("timestamp منبع")), "unknown source freshness must remain explicit");
assert(["limited", "low", "insufficient"].includes(ranked[0].confidence), "unverified source data must never receive high confidence");
assert(Boolean(ranked.find((item) => item.symbol === "وبملت")?.components.some((part) => part.key === "daily_momentum")), "daily momentum should be represented as an explainable component");

const ambiguousUniverse = [...universe, ...normalizeMarketWatchRows([
  { lva: "فملی", pdv: 111, pcl: 110, py: 100, qtj: 1000, qtc: 111000 },
])];
const ambiguous = buildOpportunityResearch([{ symbol: "فملی", row: null }], ambiguousUniverse)[0];
assert(ambiguous.status === "ambiguous" && ambiguous.researchPriorityScore === null, "ambiguous instrument identity must block scoring");

const missing = buildOpportunityResearch([{ symbol: "غایب", row: null }], universe)[0];
assert(missing.status === "missing" && missing.researchPriorityScore === null, "missing symbols must not receive invented scores");

const thinUniverse = normalizeMarketWatchRows([{ lva: "نمادکم‌داده", pdv: 100 }]);
const thin = buildOpportunityResearch([{ symbol: "نمادکم‌داده", row: null }], thinUniverse)[0];
assert(thin.status === "insufficient" && thin.researchPriorityScore === null, "insufficient evidence must not produce a numeric score");

const report = buildOpportunityResearchReport(ranked, "2026-12-29T10:00:00.000Z");
assert(report.includes("گزارش موتور ارزیابی فرصت") && report.includes("فملی"), "full report should include title and selected symbols");
assert(report.includes("هیچ سفارش معاملاتی"), "report must state that no orders were placed");
console.log("Opportunity research engine tests passed");
