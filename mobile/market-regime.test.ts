import { assessMarketRegime, type MarketRegimeInput } from "./market-regime";
import type { Candle } from "./trade-analysis";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
const nowMs = Date.parse("2026-12-23T09:30:00+03:30");
function candles(count: number, start: number, drift: number): Candle[] {
  return Array.from({ length: count }, (_, i) => {
    const close = start + i * drift;
    return {
      timestamp: new Date(nowMs - (count - i - 1) * 24 * 60 * 60_000).toISOString(),
      open: close - 1, high: close + 2, low: close - 2, close, volume: 1000 + i * 5,
    };
  });
}
function base(overrides: Partial<MarketRegimeInput> = {}): MarketRegimeInput {
  return {
    indexCandles: candles(60, 100, 1),
    indexSourceTimestamp: new Date(nowMs - 60_000).toISOString(),
    nowMs, advances: 400, declines: 200, unchanged: 100,
    breadthSourceTimestamp: new Date(nowMs - 60_000).toISOString(),
    marketTurnover: 1_200_000, average20DayTurnover: 1_000_000,
    turnoverSourceTimestamp: new Date(nowMs - 60_000).toISOString(),
    ...overrides,
  };
}
const bullish = assessMarketRegime(base());
assert(bullish.regime === "bullish", "rising trend and positive breadth should classify bullish");
assert(bullish.allowNewCandidates, "bullish context may allow downstream candidate analysis");
assert(bullish.confidence !== null, "complete evidence should produce confidence");
const stale = assessMarketRegime(base({ indexSourceTimestamp: new Date(nowMs - 3 * 24 * 60 * 60_000).toISOString() }));
assert(stale.regime === "unknown" && !stale.allowNewCandidates, "stale index must block candidate generation");
const noBreadth = assessMarketRegime(base({ advances: null }));
assert(noBreadth.regime === "unknown", "missing breadth must fail closed");
const bearish = assessMarketRegime(base({
  indexCandles: candles(60, 300, -1),
  advances: 100, declines: 500, unchanged: 100,
}));
assert(bearish.regime === "bearish" && !bearish.allowNewCandidates, "bearish trend and breadth should block new candidates");
const zeroBreadth = assessMarketRegime(base({ advances: 0, declines: 0, unchanged: 0 }));
assert(zeroBreadth.regime === "unknown", "zero total breadth must be rejected");
const highVol = assessMarketRegime(base(), { highAtrPct: 1 });
assert(highVol.regime === "high_volatility" && !highVol.allowNewCandidates, "high volatility must veto new candidates");
console.log("Market regime tests passed");
