import { buildOpportunityResearch, buildOpportunityResearchReport } from "./opportunity-engine";
import { normalizeMarketWatchRows } from "./marketwatch";

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const universe = normalizeMarketWatchRows([
  { lva: "فملی", pdv: 110, pcl: 109, py: 100, pmn: 98, pmx: 112, qtj: 9000, qtc: 990000, ztt: 100, insCode: "1001" },
  { lva: "وبملت", pdv: 102, pcl: 101, py: 100, pmn: 99, pmx: 103, qtj: 4000, qtc: 408000, ztt: 60, insCode: "1002" },
  { lva: "نوری", pdv: 95, pcl: 96, py: 100, pmn: 92, pmx: 101, qtj: 2000, qtc: 190000, ztt: 30, insCode: "1003" },
]);
const completeEvidence = {
  freshness: "live_verified" as const,
  coverage: { required: 5, available: 5, missing: 0, stale: 0, invalid: 0, conflicting: 0 },
  identityUnique: true,
  conflictsResolved: true,
};

const defaultItem = buildOpportunityResearch([{ symbol: "فملی", row: null }], universe)[0];
assert(defaultItem.researchPriorityScore !== null, "relative research priority must remain available");
const totalResearchWeight = defaultItem.components.reduce((sum, item) => sum + item.weight, 0);
const liquidityAndActivityWeight = defaultItem.components
  .filter((item) => item.key === "liquidity" || item.key === "relative_activity")
  .reduce((sum, item) => sum + item.weight, 0);
assert(Math.abs(totalResearchWeight - 1) < 0.0001, "research weights must total 100 percent");
assert(liquidityAndActivityWeight <= 0.3001, "liquidity and activity must not dominate half of the opportunity score");
assert(defaultItem.tradeAssessment.status === "blocked", "research priority must never become an order permission");
assert(defaultItem.tradeAssessment.readiness.state === "blocked_by_freshness",
  "unverified source timestamps must block readiness even when the research score is high");
assert(defaultItem.tradeAssessment.readiness.blockers.some((item) => item.includes("تازگی")),
  "freshness blocker must be explicit");
assert(defaultItem.tradeAssessment.readiness.blockers.some((item) => item.includes("پوشش")),
  "missing required evidence domains must be reported independently");
assert(defaultItem.tradeAssessment.coverage.available === 1 && defaultItem.tradeAssessment.coverage.required === 5,
  "trade evidence coverage must be separate from research-component coverage");

const candidateOnlyRow = {
  ...universe[0],
  sourceTimestampCandidate: "2026-12-30T09:59:00Z",
  sourceTimestampStatus: "candidate_unverified" as const,
};
const candidateOnly = buildOpportunityResearch([{ symbol: "فملی", row: candidateOnlyRow }], universe)[0];
assert(candidateOnly.tradeAssessment.readiness.state === "blocked_by_freshness",
  "an unverified source timestamp candidate must never unlock readiness");

const staleHighPriority = buildOpportunityResearch([{
  symbol: "فملی", row: null,
  readinessEvidence: { ...completeEvidence, freshness: "stale" },
}], universe)[0];
assert(staleHighPriority.researchPriorityScore !== null && staleHighPriority.tradeAssessment.readiness.state === "blocked_by_freshness",
  "a high rank cannot bypass stale data");

const eligibleForReview = buildOpportunityResearch([{
  symbol: "فملی", row: null, readinessEvidence: completeEvidence,
}], universe)[0];
assert(eligibleForReview.tradeAssessment.readiness.state === "eligible_for_review",
  "fresh verified evidence and complete coverage may permit expert review");
assert(eligibleForReview.tradeAssessment.status === "blocked" && eligibleForReview.tradeAssessment.score === null,
  "eligible for review must not create a trade score or order permission");
assert(eligibleForReview.tradeAssessment.coverage.available === 5,
  "complete required evidence coverage must be exposed separately");

const lastSession = buildOpportunityResearch([{
  symbol: "فملی", row: null,
  readinessEvidence: { ...completeEvidence, freshness: "last_session" },
}], universe)[0];
assert(lastSession.tradeAssessment.readiness.state === "eligible_for_review" &&
  lastSession.tradeAssessment.readiness.blockers.some((item) => item.includes("آخرین جلسه")),
  "last-session data may permit historical review only, never a live signal");

const missingCoverage = buildOpportunityResearch([{
  symbol: "فملی", row: null,
  readinessEvidence: {
    ...completeEvidence,
    coverage: { ...completeEvidence.coverage, available: 4, missing: 1 },
  },
}], universe)[0];
assert(missingCoverage.tradeAssessment.readiness.state === "blocked_by_coverage",
  "missing evidence domains must block review readiness");

const conflict = buildOpportunityResearch([{
  symbol: "فملی", row: null,
  readinessEvidence: {
    ...completeEvidence,
    coverage: { ...completeEvidence.coverage, conflicting: 1 },
    conflictsResolved: false,
  },
}], universe)[0];
assert(conflict.tradeAssessment.readiness.state === "blocked_by_conflict",
  "unresolved conflicts must block readiness");

const missing = buildOpportunityResearch([{ symbol: "مپنا", row: null }], universe)[0];
assert(missing.status === "missing" && missing.researchPriorityScore === null,
  "missing symbols must remain missing without a fabricated score");
assert(missing.tradeAssessment.readiness.state === "not_evaluable",
  "missing symbols must not become eligible for review");

const report = buildOpportunityResearchReport([defaultItem], "2026-12-30T08:34:30.000Z");
assert(report.includes("آمادگی بررسی: blocked_by_freshness"),
  "report must expose readiness separately from relative research rank");
assert(report.includes("پوشش شواهد الزامی: 1/5"),
  "report must expose required evidence coverage independently");
assert(report.includes("هیچ سفارش معاملاتی"),
  "report must preserve the no-orders safety statement");

console.log("Opportunity readiness integration tests passed");
