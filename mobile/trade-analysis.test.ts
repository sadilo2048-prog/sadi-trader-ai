import { analyzeTradeOpportunity, type Candle, type TradeAnalysisInput } from "./trade-analysis";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

const nowMs = Date.parse("2026-12-23T09:30:00+03:30");
function candles(count: number, intervalMinutes: number, base = 100): Candle[] {
  return Array.from({ length: count }, (_, index) => {
    const close = base + index * 0.15;
    return {
      timestamp: new Date(nowMs - (count - index) * intervalMinutes * 60_000).toISOString(),
      open: close - 0.1,
      high: close + 0.8,
      low: close - 0.8,
      close,
      volume: 1000 + (index % 5) * 100,
    };
  });
}
function baseInput(): TradeAnalysisInput {
  return {
    symbol: "نمادآزمایشی",
    isin: "IR0000000001",
    horizon: "swing_3_7d",
    nowMs,
    quotes: [
      { source: "source-a", isin: "IR0000000001", price: 105, sourceTimestamp: new Date(nowMs - 60_000).toISOString() },
      { source: "source-b", isin: "IR0000000001", price: 105.1, sourceTimestamp: new Date(nowMs - 90_000).toISOString() },
    ],
    candles: { "1d": candles(40, 1440) },
    adjustedDailyHistoryVerified: true,
    orderBook: { bestBid: 104.9, bestAsk: 105.1, bidDepth: 100_000, askDepth: 90_000 },
    turnover: 1_000_000_000,
    capitalToman: 100_000_000,
    maxRiskPct: 1,
    maxPositionPct: 25,
    feePctPerSide: 0.3,
    slippagePctPerSide: 0.1,
  };
}

const incomplete = analyzeTradeOpportunity({ ...baseInput(), quotes: [] });
assert(incomplete.status === "blocked" && incomplete.score === null, "missing independent fresh quotes must block analysis");
assert(incomplete.missingEvidence.some((item) => item.includes("دو منبع")), "blocked result must explain missing source evidence");

const ambiguous = analyzeTradeOpportunity({
  ...baseInput(),
  quotes: [
    { source: "source-a", isin: "OTHER", price: 105, sourceTimestamp: new Date(nowMs - 30_000).toISOString() },
    { source: "source-b", isin: "IR0000000001", price: 105, sourceTimestamp: new Date(nowMs - 30_000).toISOString() },
  ],
});
assert(ambiguous.status === "blocked", "a mismatched instrument identity must block analysis");

const valid = analyzeTradeOpportunity(baseInput());
assert(valid.status !== "blocked", "complete validated sample evidence should produce a watch/candidate assessment");
assert(valid.entryLow !== null && valid.stopLoss !== null && valid.target1 !== null, "a complete plan should contain conditional levels");
assert(valid.positionShares !== null && valid.estimatedLossAtStopToman !== null, "capital and risk sizing should be calculated");
assert(valid.estimatedHoldingTradingDays?.min === 3 && valid.estimatedHoldingTradingDays.max === 7, "holding horizon should be explicit");

const intraday = analyzeTradeOpportunity({
  ...baseInput(),
  horizon: "intraday_1_2d",
  candles: { "1m": candles(40, 1), "5m": candles(40, 5), "15m": candles(40, 15) },
  adjustedDailyHistoryVerified: false,
});
assert(intraday.status !== "blocked", "intraday analysis should use its required 1m/5m/15m evidence without daily adjustment flag");

const stale = analyzeTradeOpportunity({
  ...baseInput(),
  quotes: baseInput().quotes.map((quote) => ({ ...quote, sourceTimestamp: new Date(nowMs - 60 * 60_000).toISOString() })),
});
assert(stale.status === "blocked", "stale quotes must block actionable analysis");

const staleCandles = analyzeTradeOpportunity({
  ...baseInput(),
  candles: { "1d": candles(40, 1440).map((candle) => ({ ...candle, timestamp: new Date(nowMs - 10 * 24 * 60 * 60_000).toISOString() })) },
});
assert(staleCandles.status === "blocked", "stale candle history must block analysis");

const invalidRisk = analyzeTradeOpportunity({ ...baseInput(), maxRiskPct: Number.NaN });
assert(invalidRisk.status === "blocked", "non-finite risk settings must be rejected");

console.log("Trade analysis tests passed");
