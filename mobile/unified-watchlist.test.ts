import * as assert from "node:assert/strict";
import {
  buildUnifiedWatchlistEvidence,
  buildUnifiedWatchlistReport,
  getUnifiedOutputProfile,
  chunkUnifiedWatchlistItems,
} from "./unified-watchlist";
import type { MarketSnapshot } from "./market-data-pipeline";
import type { OpportunityResearchItem } from "./opportunity-engine";

function makeSnapshot(symbols: string[]): MarketSnapshot {
  return {
    status: "partial",
    source: "TSETMC public CDN",
    endpoint: "https://example.invalid/marketwatch",
    requestStartedAt: "2026-12-30T06:00:00.000Z",
    receivedAt: "2026-12-30T06:00:01.000Z",
    durationMs: 1000,
    httpStatus: 200,
    recordCount: symbols.length,
    symbolCount: symbols.length,
    exactDuplicateRowsRemoved: 0,
    ambiguousSymbolGroups: 0,
    timestampEvidence: { candidateUnverified: symbols.length, invalid: 0, missing: 0, verified: 0 },
    rows: symbols.map((symbol, index) => ({
      symbol,
      normalizedSymbol: symbol,
      last: 100 + index,
      close: 99 + index,
      yesterday: 98 + index,
      first: 98 + index,
      low: 97 + index,
      high: 101 + index,
      volume: 1000 + index,
      turnover: 100000 + index,
      tradeCount: 10 + index,
      instrumentCode: String(1000 + index),
      isin: null,
      sourceTimestampCandidate: "12:00",
      sourceTimestampStatus: "candidate_unverified",
    })),
    tradeSignalsAllowed: false,
    error: null,
    qualityNotes: ["timestamp منبع تأیید نشده است.", "داده cached نیست."],
  } as unknown as MarketSnapshot;
}

function makeItems(symbols: string[]): OpportunityResearchItem[] {
  return symbols.map((symbol, index) => ({
    symbol,
    status: index === 2 ? "insufficient" : "ranked",
    researchPriorityScore: index === 2 ? null : 60 - index,
    rank: index === 2 ? null : index + 1,
    confidence: "limited",
    evidenceCoveragePct: 50,
    components: [],
    reasons: ["فعالیت نسبی مناسب", "شواهد ثانویه"],
    limitations: ["زمان منبع تأیید نشده", index === 2 ? "حجم ناموجود برای این نماد" : "تازگی معتبر نماد تأیید نشده"],
    tradeAssessment: { status: "blocked", score: null, missing: ["timestamp"] },
  })) as unknown as OpportunityResearchItem[];
}

const threeSymbols = ["فملی", "وبملت", "نوری"];
const threeSnapshot = makeSnapshot(threeSymbols);
const threeItems = makeItems(threeSymbols);
const threeEvidence = buildUnifiedWatchlistEvidence(threeSnapshot, threeItems, "2026-12-30T06:00:02.000Z");
assert.equal(getUnifiedOutputProfile(3), "full");
assert.equal(getUnifiedOutputProfile(4), "compact");
assert.equal(getUnifiedOutputProfile(10), "compact");
assert.equal(getUnifiedOutputProfile(11), "aggregate");
const partitioned = chunkUnifiedWatchlistItems(["a", "b", "c", "d", "e", "f", "g"]);
assert.deepEqual(partitioned.map((batch) => batch.length), [3, 3, 1]);
assert.deepEqual(partitioned.flat(), ["a", "b", "c", "d", "e", "f", "g"], "batching must retain every selected symbol exactly once");
assert.deepEqual(chunkUnifiedWatchlistItems(["a", "b"], 1), [["a"], ["b"]]);
assert.equal(threeEvidence.marketDataStatus, "partial");
assert.equal(threeEvidence.sourceObservations[0].identityVerified, false);
const fullFeatures = threeEvidence.marketFeatures?.[0] as {
  outputProfile: string;
  watchlist: Array<{ researchAndReadiness: { researchPriority: string; readiness: string } }>;
};
assert.equal(fullFeatures.outputProfile, "full");
assert.equal(fullFeatures.watchlist.length, 3);
assert.ok(fullFeatures.watchlist[0].researchAndReadiness.researchPriority.includes("60"));
assert.equal(fullFeatures.watchlist[0].researchAndReadiness.readiness, "blocked_by_freshness");
assert.ok(threeEvidence.limitations.some((item) => item.includes("timestamp")));
const fullReport = buildUnifiedWatchlistReport(threeSnapshot, threeItems);
assert.ok(fullReport.includes("حالت گزارش: کامل"));
assert.ok(fullReport.includes("فملی"));
assert.ok(fullReport.includes("تأییدنشده"));
assert.ok(fullReport.includes("آمادگی بررسی"));
assert.ok(fullReport.includes("هیچ سفارش معاملاتی"));
assert.equal(fullReport.split("محدودیت‌های مشترک").length - 1, 1);
assert.equal(fullReport.split("زمان منبع تأیید نشده").length - 1, 1, "shared limitations should be printed once");

const fiveSymbols = ["فملی", "وبملت", "نوری", "فارس", "بفجر"];
const fiveSnapshot = makeSnapshot(fiveSymbols);
const fiveItems = makeItems(fiveSymbols);
const compactReport = buildUnifiedWatchlistReport(fiveSnapshot, fiveItems);
assert.ok(compactReport.includes("حالت گزارش: فشرده"));
fiveSymbols.forEach((symbol) => assert.ok(compactReport.includes(symbol), "compact report must retain every selected symbol"));
assert.ok(compactReport.includes("حجم/ارزش/تعداد"), "compact output should preserve activity fields");
assert.ok(compactReport.length < fullReport.length * 2.2, "compact output should avoid repeating full detail blocks");

const manySymbols = Array.from({ length: 20 }, (_, index) => "نماد-" + (index + 1));
const manySnapshot = makeSnapshot(manySymbols);
const manyItems = makeItems(manySymbols);
const aggregateReport = buildUnifiedWatchlistReport(manySnapshot, manyItems);
assert.ok(aggregateReport.includes("حالت گزارش: تجمیعی"));
manySymbols.forEach((symbol) => assert.ok(aggregateReport.includes(symbol), "aggregate report must retain every selected symbol"));
assert.ok(aggregateReport.length < manySymbols.length * 500, "aggregate report should remain compact as symbol count grows");

const aggregateEvidence = buildUnifiedWatchlistEvidence(fiveSnapshot, fiveItems, "2026-12-30T06:00:02.000Z", 20);
const aggregateFeatures = aggregateEvidence.marketFeatures?.[0] as {
  outputProfile: string;
  totalWatchlistSymbols: number;
  batchSymbolCount: number;
  watchlist: Array<{ symbol: string; quote: Record<string, unknown> | null; researchAndReadiness: { readiness: string } }>;
};
assert.equal(aggregateFeatures.outputProfile, "aggregate");
assert.equal(aggregateFeatures.totalWatchlistSymbols, 20);
assert.equal(aggregateFeatures.batchSymbolCount, 5);
assert.equal(aggregateFeatures.watchlist.length, 5, "a batch must retain all symbols in that batch");
assert.ok(aggregateFeatures.watchlist[0].quote && "volume" in aggregateFeatures.watchlist[0].quote);
assert.ok(!("first" in (aggregateFeatures.watchlist[0].quote ?? {})), "aggregate evidence should omit nonessential quote fields");
assert.ok(aggregateFeatures.watchlist[0].researchAndReadiness.readiness, "freshness/readiness gates must remain in compact evidence");
assert.ok(aggregateEvidence.limitations.some((item) => item.includes("محدودیت مشترک")));

console.log("unified watchlist adaptive output and evidence-gate tests passed");
