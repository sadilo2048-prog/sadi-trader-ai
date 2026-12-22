import { reviewOpenPosition, type PositionReviewInput } from "./position-management";
import { assessMarketRegime } from "./market-regime";
import type { Candle } from "./trade-analysis";
function assert(condition:unknown,message:string):asserts condition{if(!condition)throw new Error(message);}
const now=Date.parse("2026-12-23T09:30:00+03:30");
function candles(n:number):Candle[]{return Array.from({length:n},(_,i)=>({timestamp:new Date(now-(n-i-1)*86400000).toISOString(),open:100+i,high:103+i,low:98+i,close:101+i,volume:1000}));}
const regime=assessMarketRegime({indexCandles:candles(60),indexSourceTimestamp:new Date(now-60000).toISOString(),nowMs:now,advances:400,declines:200,unchanged:100,breadthSourceTimestamp:new Date(now-60000).toISOString(),marketTurnover:1200,average20DayTurnover:1000,turnoverSourceTimestamp:new Date(now-60000).toISOString()});
function base(overrides:Partial<PositionReviewInput>={}):PositionReviewInput{return{
 symbol:"نماد",instrumentId:"ISIN",identityVerified:true,quantity:100,averageCostToman:150,currentPrice:160,
 sourceTimestamp:new Date(now-60000).toISOString(),nowMs:now,entryTimestamp:new Date(now-2*86400000).toISOString(),
 horizon:"swing_3_7d",hardStopPrice:140,target1:155,target2:170,highestCloseSinceEntry:165,
 dailyCandles:candles(30),feePctPerSide:0.3,slippagePctPerSide:0.1,marketRegime:regime,...overrides,
};}
const target=reviewOpenPosition(base());
assert(target.status==="trim"&&target.targetReached==="target1","target one should suggest partial profit review");
assert(target.netPnlPct!==null&&target.netPnlToman!==null,"net PnL should include estimated fees and slippage");
assert(target.manualActionOnly,"position review must remain manual");
const stop=reviewOpenPosition(base({currentPrice:130}));
assert(stop.status==="exit","hard stop should trigger exit review");
const stale=reviewOpenPosition(base({sourceTimestamp:new Date(now-3600000).toISOString()}));
assert(stale.status==="blocked","stale quotes must block position advice");
const unknown=reviewOpenPosition(base({instrumentId:null}));
assert(unknown.status==="blocked","unverified identity must block position advice");
console.log("Position management tests passed");
