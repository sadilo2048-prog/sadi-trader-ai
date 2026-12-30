import * as assert from "node:assert/strict";
import {
  buildUnifiedWatchlistEvidence,
  buildUnifiedWatchlistReport,
  getUnifiedOutputProfile,
} from "./unified-watchlist";
import type { MarketSnapshot } from "./market-data-pipeline";
import type { OpportunityResearchItem } from "./opportunity-engine";

function makeSnapshot(symbols: string[]): MarketSnapshot {
  return {
    status: "partial",
    source: "TSETMC public CDN",
    endpoint: "https://example.invalid/marketwatch",
    requestStartedAt: "2026-12-29T10:00:00.000Z",
    receivedAt: "2026-12-29T10:00:01.000Z",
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
const threeEvidence = buildUnifiedWatchlistEvidence(threeSnapshot, threeItems, "2026-12-29T10:00:02.000Z");
assert.equal(getUnifiedOutputProfile(3), "full");
assert.equal(getUnifiedOutputProfile(4), "compact");
assert.equal(getUnifiedOutputProfile(10), "compact");
assert.equal(getUnifiedOutputProfile(11), "aggregate");
assert.equal(threeEvidence.marketDataStatus, "partial");
assert.equal(threeEvidence.sourceObservations[0].identityVerified, false);
assert.equal((threeEvidence.marketFeatures?.[0] as { watchlist: unknown[] }).watchlist.length, 3);
assert.ok(threeEvidence.limitations.some((item) => item.includes("timestamp")));
const fullReport = buildUnifiedWatchlistReport(threeSnapshot, threeItems);
assert.ok(fullReport.includes("فملی"));
assert.ok(fullReport.includes("تأییدنشده"));
assert.ok(fullReport.includes("هیچ سفارش معاملاتی"));
assert.equal(fullReport.split("محدودیت‌های مشترک").length - 1, 1);
assert.equal(fullReport.split("زمان منبع تأیید نشده").length - 1, 1, "shared limitations should be printed once, not repeated per symbol");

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
manySymbols.forEach((symbol) => assert.ok(aggregateReport.includes(symbol), "aggregate output must not drop a symbol"));
assert.ok(aggregateReport.length < manySymbols.length * 500, "aggregate report should remain compact as symbol count grows");

const compactEvidence = buildUnifiedWatchlistEvidence(fiveSnapshot, fiveItems, undefined, 20);
const feature = compactEvidence.marketFeatures?.[0] as {
  outputProfile: string;
  totalWatchlistSymbols: number;
  watchlist: Array<{ symbol: string; quote: Record<string, unknown> | null }>;
};
assert.equal(feature.outputProfile, "aggregate");
assert.equal(feature.totalWatchlistSymbols, 20);
assert.equal(feature.watchlist.length, 5, "a batch must retain all symbols in that batch");
assert.ok(feature.watchlist[0].quote && "volume" in feature.watchlist[0].quote);
assert.ok(!("first" in (feature.watchlist[0].quote ?? {})), "aggregate evidence should omit nonessential repeated quote fields");
assert.ok(compactEvidence.limitations.some((item) => item.includes("محدودیت مشترک")), "shared limitations should be represented once");

console.log("unified watchlist output manager tests passed");