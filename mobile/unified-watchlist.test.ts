import * as assert from "node:assert/strict";
import { buildUnifiedWatchlistEvidence, buildUnifiedWatchlistReport } from "./unified-watchlist";
import type { MarketSnapshot } from "./market-data-pipeline";
import type { OpportunityResearchItem } from "./opportunity-engine";

const snapshot = {
  status: "partial",
  source: "TSETMC public CDN",
  endpoint: "https://example.invalid/marketwatch",
  requestStartedAt: "2026-12-29T10:00:00.000Z",
  receivedAt: "2026-12-29T10:00:01.000Z",
  durationMs: 1000,
  httpStatus: 200,
  recordCount: 1,
  symbolCount: 1,
  exactDuplicateRowsRemoved: 0,
  ambiguousSymbolGroups: 0,
  timestampEvidence: { candidateUnverified: 1, invalid: 0, missing: 0, verified: 0 },
  rows: [{
    symbol: "فملی", normalizedSymbol: "فملی", last: 100, close: 99, yesterday: 98,
    first: 98, low: 97, high: 101, volume: 1000, turnover: 100000,
    tradeCount: 10, instrumentCode: "123", isin: null,
    sourceTimestampCandidate: "12:00", sourceTimestampStatus: "candidate_unverified",
  }],
  tradeSignalsAllowed: false,
  error: null,
  qualityNotes: ["timestamp منبع تأیید نشده است."],
} as unknown as MarketSnapshot;

const items = [{
  symbol: "فملی", status: "ranked", researchPriorityScore: 60, rank: 1,
  confidence: "limited", evidenceCoveragePct: 50, components: [],
  reasons: ["فعالیت نسبی مناسب"], limitations: ["زمان منبع تأیید نشده"],
  tradeAssessment: { status: "blocked", score: null, missing: ["timestamp"] },
}] as unknown as OpportunityResearchItem[];

const evidence = buildUnifiedWatchlistEvidence(snapshot, items, "2026-12-29T10:00:02.000Z");
assert.equal(evidence.marketDataStatus, "partial");
assert.equal(evidence.sourceObservations[0].identityVerified, false);
const watchlistEvidence = (evidence.marketFeatures?.[0] as { watchlist: Array<{ researchAndReadiness: { researchPriority: string; readiness: string } }> }).watchlist;
assert.equal(watchlistEvidence.length, 1);
assert.ok(watchlistEvidence[0].researchAndReadiness.researchPriority.includes("60"));
assert.equal(watchlistEvidence[0].researchAndReadiness.readiness, "blocked_by_freshness");
assert.ok(evidence.limitations.some((item) => item.includes("timestamp")));
const report = buildUnifiedWatchlistReport(snapshot, items);
assert.ok(report.includes("فملی"));
assert.ok(report.includes("تأییدنشده"));
assert.ok(report.includes("آمادگی بررسی"));
assert.ok(report.includes("اولویت پژوهشی و آمادگی بررسی دو معیار مستقل هستند"));
assert.ok(report.includes("هیچ سفارش معاملاتی"));
console.log("unified watchlist tests passed");
