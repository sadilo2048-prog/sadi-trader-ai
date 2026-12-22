import { calculateMarketFeatures, type MarketFeaturesInput } from "./market-features";
import { assessMarketRegime } from "./market-regime";
import type { Candle } from "./trade-analysis";
function assert(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
const now = Date.parse("2026-12-23T09:30:00+03:30");
function candles(n: number, start: number, drift: number): Candle[] {
 return Array.from({length:n},(_,i)=>{const close=start+i*drift;return {timestamp:new Date(now-(n-i-1)*86400000).toISOString(),open:close-1,high:close+2,low:close-2,close,volume:1000+i*10};});
}
const regime = assessMarketRegime({
 indexCandles:candles(60,100,1),indexSourceTimestamp:new Date(now-60000).toISOString(),nowMs:now,
 advances:400,declines:200,unchanged:100,breadthSourceTimestamp:new Date(now-60000).toISOString(),
 marketTurnover:1200000,average20DayTurnover:1000000,turnoverSourceTimestamp:new Date(now-60000).toISOString(),
});
function base(overrides: Partial<MarketFeaturesInput> = {}): MarketFeaturesInput {
 return {
  symbol:"نماد",instrumentId:"ISIN-1",instrumentIdentityVerified:true,
  stockDaily:candles(60,100,1),stockIntraday5m:candles(40,150,0.2),benchmarkDaily:candles(60,100,0.5),
  stockSourceTimestamp:new Date(now-60000).toISOString(),intradaySourceTimestamp:new Date(now-30000).toISOString(),
  benchmarkSourceTimestamp:new Date(now-60000).toISOString(),nowMs:now,
  bestBid:159,bestAsk:160,bidDepth:10000,askDepth:5000,currentTurnover:1200000,average20DayTurnover:1000000,
  marketRegime:regime,...overrides,
 };
}
const result=calculateMarketFeatures(base());
assert(result.status==="assessable","complete and fresh evidence should be assessable");
assert(result.score!==null && result.score>=0 && result.score<=100,"score must remain bounded");
assert(result.rsi14!==null && result.rsi14>=0 && result.rsi14<=100,"RSI must be bounded");
assert(result.spreadPct!==null && result.orderBookImbalance!==null,"book metrics should be calculated");
const stale=calculateMarketFeatures(base({intradaySourceTimestamp:new Date(now-3600000).toISOString()}));
assert(stale.status==="blocked" && stale.score===null,"stale intraday data must block feature score");
const unverified=calculateMarketFeatures(base({instrumentIdentityVerified:false}));
assert(unverified.status==="blocked","unverified identity must block feature score");
const bearishRegime=assessMarketRegime({
 indexCandles:candles(60,300,-1),indexSourceTimestamp:new Date(now-60000).toISOString(),nowMs:now,
 advances:100,declines:500,unchanged:100,breadthSourceTimestamp:new Date(now-60000).toISOString(),
 marketTurnover:1200000,average20DayTurnover:1000000,turnoverSourceTimestamp:new Date(now-60000).toISOString(),
});
const riskOff=calculateMarketFeatures(base({marketRegime:bearishRegime}));
assert(riskOff.status==="blocked","bearish market regime must block long candidates");
console.log("Market feature tests passed");
