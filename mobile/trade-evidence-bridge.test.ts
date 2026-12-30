import { assessTsetmcTradeEvidence, formatTsetmcTradeEvidenceAssessment } from "./trade-evidence-bridge";
import type { TsetmcEvidence } from "./tsetmc-client";

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function fixture(): TsetmcEvidence {
  return {
    status: "ready",
    insCode: "12345",
    receivedAt: "2026-12-30T14:40:00.000Z",
    source: "TSETMC public CDN",
    quote: {
      status: "reachable", identityStatus: "matched", requestedInsCode: "12345",
      returnedInsCode: "12345", instrumentId: "ISIN-12345", companyIsin: "COMPANY-12345",
      symbol: "فملی", last: 1000, close: 999, open: 990, yesterday: 980,
      low: 970, high: 1010, volume: 100000, turnover: 100000000, tradeCount: 500,
      sourceTimestampCandidate: "2026-12-30T14:39:30+03:30", sourceTimestampStatus: "candidate_unverified",
    },
    orderBook: {
      status: "reachable", bestBid: 999, bestAsk: 1000, bidDepth: 20000, askDepth: 18000,
      imbalance: 0.0526, levels: [],
    },
    history: {
      status: "reachable",
      candles: [{ timestampCandidate: "2026-12-29T12:30:00+03:30", open: 970, high: 1000, low: 960, close: 999, volume: 80000 }],
      rejectedRows: 0, adjustedHistoryVerified: false,
    },
    clientType: {
      status: "reachable", individualBuyVolume: 100000, individualSellVolume: 80000,
      individualNetVolume: 20000, nonIndividualBuyVolume: 40000, nonIndividualSellVolume: 60000,
      nonIndividualNetVolume: -20000, individualBuyCount: 50, individualSellCount: 40,
      nonIndividualBuyCount: 10, nonIndividualSellCount: 12, sourceTimestamp: null, freshness: "unknown",
    },
    tradeSignalsAllowed: false,
    notes: [],
  };
}
const result = assessTsetmcTradeEvidence(fixture(), "12345");
assert(result.identity === "matched", "matching InsCode should be recognized");
assert(result.tradeDecision === "WAIT" && !result.tradeDecisionAllowed, "one TSETMC response must never authorize a trade");
assert(result.verifiedCoverage.available === 0, "candidate timestamps and receive time must not count as verified evidence");
assert(result.presentUnverified === 4, "quote, book, spread and flow should remain present but unverified");
assert(result.missing === 1, "daily history must not be mislabelled as intraday candles");
assert(result.domains.orderBook.state === "present_unverified", "order book without source time must remain unverified");
assert(result.domains.spread.value !== null && result.domains.spread.state === "present_unverified", "spread can be calculated but not trusted as fresh");
assert(result.domains.moneyFlow.state === "present_unverified", "client type volume without source time is not verified flow");
assert(formatTsetmcTradeEvidenceAssessment(result).includes("WAIT"), "report should expose the safe wait decision");

const mismatch = assessTsetmcTradeEvidence(fixture(), "99999");
assert(mismatch.identity === "mismatch" && mismatch.conflicting > 0, "cross-instrument InsCode must be reported as conflict");
const invalidTime = fixture();
invalidTime.quote.sourceTimestampStatus = "invalid";
assert(assessTsetmcTradeEvidence(invalidTime, "12345").domains.quoteFreshness.state === "invalid", "invalid source time must remain invalid");
const noBook = fixture();
noBook.orderBook.status = "empty";
assert(assessTsetmcTradeEvidence(noBook, "12345").domains.orderBook.state === "missing", "empty order book must be missing");
const zeroFlow = fixture();
zeroFlow.clientType.individualBuyVolume = 0;
zeroFlow.clientType.individualSellVolume = 0;
assert(assessTsetmcTradeEvidence(zeroFlow, "12345").domains.moneyFlow.state === "present_unverified", "zero volumes are valid observations, not missing data");
console.log("TSETMC trade evidence bridge tests passed");
