import { decideTrade } from "./trade-decision-engine";
import type { TradeDecisionInput } from "./trade-decision-engine";
import type { Candle } from "./trade-analysis";

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const nowMs = Date.parse("2026-12-30T09:30:00.000Z");
const fresh = "2026-12-30T09:29:30.000Z";
const instrumentId = "INS-1001";
function candles(intervalMs = 60_000): Candle[] {
  return Array.from({ length: 40 }, (_, index) => {
    const close = 109.5 + (index % 5) * 0.12;
    return {
      timestamp: new Date(nowMs - (39 - index) * intervalMs).toISOString(),
      open: close - 0.08,
      high: close + 1.2,
      low: close - 0.45,
      close,
      volume: index === 39 ? 2400 : 1000,
    };
  });
}
function fixture(): TradeDecisionInput {
  const oneMinute = candles(60_000);
  const fiveMinute = candles(5 * 60_000);
  const fifteenMinute = candles(15 * 60_000);
  const rows = oneMinute;
  const current = rows[rows.length - 1].close;
  return {
    analysis: {
      symbol: "فملی",
      isin: "ISIN-1001",
      horizon: "intraday_1_2d",
      nowMs,
      quotes: [
        { source: "TSETMC", isin: "ISIN-1001", price: current, sourceTimestamp: fresh },
        { source: "TSE", isin: "ISIN-1001", price: current * 1.001, sourceTimestamp: fresh },
      ],
      candles: { "1m": oneMinute, "5m": fiveMinute, "15m": fifteenMinute },
      adjustedDailyHistoryVerified: false,
      orderBook: { bestBid: current - 0.05, bestAsk: current + 0.05, bidDepth: 12000, askDepth: 9000 },
      turnover: 2_000_000_000,
      capitalToman: 7_000_000,
      maxRiskPct: 1,
      maxPositionPct: 20,
      feePctPerSide: 0.4,
      slippagePctPerSide: 0.1,
    },
    evidence: {
      instrumentId,
      instrumentIsin: "ISIN-1001",
      identityVerified: true,
      verifiedQuoteSources: ["TSETMC", "TSE"],
      sessionOpenConfirmed: true,
      candleInstrumentId: instrumentId,
      orderBookInstrumentId: instrumentId,
      orderBookTimestamp: fresh,
      orderBookSourceVerified: true,
      moneyFlow: {
        instrumentId,
        sourceTimestamp: fresh,
        sourceVerified: true,
        buyVolume: 150_000,
        sellVolume: 100_000,
      },
    },
  };
}

const eligible = decideTrade(fixture());
assert(eligible.action === "BUY", "complete, fresh, instrument-matched bullish evidence should allow a BUY decision");
assert(eligible.evidenceState === "complete", "BUY requires complete evidence");
assert(eligible.positionShares !== null && eligible.positionShares > 0, "BUY must include risk-sized quantity");
assert(eligible.stopLoss !== null && eligible.target1 !== null, "BUY must include stop and target");
assert(eligible.manualExecutionOnly, "the engine must never execute broker orders");

const stale = fixture();
stale.analysis.quotes[0].sourceTimestamp = "2026-12-30T09:00:00.000Z";
assert(decideTrade(stale).action === "WAIT", "stale source quote must block decisions");

const timezoneFree = fixture();
timezoneFree.evidence.orderBookTimestamp = "2026-12-30T09:29:30";
assert(decideTrade(timezoneFree).action === "WAIT", "timezone-free order-book timestamp must block decisions");

const mismatch = fixture();
mismatch.evidence.orderBookInstrumentId = "INS-OTHER";
assert(decideTrade(mismatch).action === "WAIT", "cross-instrument order-book evidence must block decisions");

const marketClosed = fixture();
marketClosed.evidence.sessionOpenConfirmed = false;
assert(decideTrade(marketClosed).action === "WAIT", "closed or unverified market session must block a fresh BUY");

const missingFlow = fixture();
missingFlow.evidence.moneyFlow = null;
assert(decideTrade(missingFlow).action === "WAIT", "missing order flow must block a BUY decision");

const negativeFlow = fixture();
negativeFlow.evidence.moneyFlow = {
  instrumentId,
  sourceTimestamp: fresh,
  sourceVerified: true,
  buyVolume: 70_000,
  sellVolume: 130_000,
};
assert(decideTrade(negativeFlow).action === "AVOID", "verified bearish flow should return AVOID, not BUY");

const conflictingQuotes = fixture();
conflictingQuotes.analysis.quotes[1].price = conflictingQuotes.analysis.quotes[0].price * 1.03;
assert(decideTrade(conflictingQuotes).action === "WAIT", "price disagreement must block a decision");


const unverifiedQuote = fixture();
unverifiedQuote.evidence.verifiedQuoteSources = ["TSETMC"];
assert(decideTrade(unverifiedQuote).action === "WAIT", "source labels without adapter verification must not qualify as independent evidence");

const unknownSource = fixture();
unknownSource.analysis.quotes[1].source = "Unverified Mirror";
assert(decideTrade(unknownSource).action === "WAIT", "unapproved source names must not count as independent quotes");

const staleOrderBook = fixture();
staleOrderBook.evidence.orderBookTimestamp = "2026-12-30T09:00:00.000Z";
assert(decideTrade(staleOrderBook).action === "WAIT", "stale order-book evidence must block a decision");

const futureFlow = fixture();
futureFlow.evidence.moneyFlow!.sourceTimestamp = "2026-12-30T10:00:00.000Z";
assert(decideTrade(futureFlow).action === "WAIT", "future flow timestamps must block a decision");

const invalidCandleTime = fixture();
invalidCandleTime.analysis.candles["5m"]![0].timestamp = "2026-12-30T09:00:00";
assert(decideTrade(invalidCandleTime).action === "WAIT", "timezone-free candle timestamps must block a decision");


const wrongCadence = fixture();
wrongCadence.analysis.candles["5m"] = candles(60_000);
assert(decideTrade(wrongCadence).action === "WAIT", "1-minute bars must not be accepted as 5-minute candles");

console.log("Trade decision engine tests passed");
