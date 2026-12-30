import { analyzeTsetmcOrderFlow } from "./order-flow";
import type { TsetmcEvidence } from "./tsetmc-client";
function assert(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message); }
const evidence: TsetmcEvidence = {
  status: "ready", insCode: "123", receivedAt: "2026-12-30T08:00:00.000Z",
  source: "TSETMC public CDN", tradeSignalsAllowed: false, notes: [],
  quote: { status:"reachable",identityStatus:"matched",requestedInsCode:"123",returnedInsCode:"123",
    instrumentId:"123",companyIsin:"C",symbol:"تست",last:1000,close:990,open:980,yesterday:970,
    low:960,high:1010,volume:10000,turnover:10000000,tradeCount:100,
    sourceTimestampCandidate:"2026-12-30T11:29:00+03:30",sourceTimestampStatus:"candidate_unverified" },
  orderBook: { status:"reachable",bestBid:990,bestAsk:1000,bidDepth:3000,askDepth:1000,imbalance:0.5,
    levels:[{buyPrice:990,buyVolume:2000,buyCount:10,sellPrice:1000,sellVolume:700,sellCount:5},
      {buyPrice:980,buyVolume:1000,buyCount:4,sellPrice:1010,sellVolume:300,sellCount:2}] },
  history: {status:"reachable",candles:[],rejectedRows:0,adjustedHistoryVerified:false},
  clientType: {status:"reachable",individualBuyVolume:1000,individualSellVolume:1500,individualNetVolume:-500,
    nonIndividualBuyVolume:2000,nonIndividualSellVolume:1000,nonIndividualNetVolume:1000,
    individualBuyCount:20,individualSellCount:10,nonIndividualBuyCount:2,nonIndividualSellCount:4,
    sourceTimestamp:null,freshness:"unknown"},
};
const result = analyzeTsetmcOrderFlow(evidence, Date.parse("2026-12-30T08:00:10.000Z"));
assert(result.status==="assessable","complete raw book and flow should be assessable as analysis only");
assert(result.spreadPct!==null && Math.abs(result.spreadPct-((10/995)*100))<0.0001,"spread should use midpoint");
assert(result.depthImbalancePct===50,"depth imbalance should be calculated from both sides");
assert(result.individualNetVolume===-500 && result.nonIndividualNetVolume===1000,"net volume should be calculated by group");
assert(result.flowDivergence===true,"opposite group flows should be flagged as divergence");
assert(result.individualNetValueEstimate===-500000,"estimated value should be explicitly arithmetic");
assert(result.individualAverageBuySize===50 && result.nonIndividualAverageSellSize===250,"average size should use counts");
assert(result.sourceFreshness==="unknown" && result.tradeSignalAllowed===false,"unknown freshness and no signal must remain enforced");
const crossed=analyzeTsetmcOrderFlow({...evidence,orderBook:{...evidence.orderBook,bestBid:1010,bestAsk:1000}});
assert(crossed.spreadPct===null && crossed.warnings.some(x=>x.includes("ناسازگار")),"crossed book must be rejected");
const mismatch=analyzeTsetmcOrderFlow({...evidence,quote:{...evidence.quote,identityStatus:"mismatch",status:"identity_mismatch"}});
assert(mismatch.status==="blocked","identity mismatch must block analysis");
console.log("Order-flow intelligence tests passed");
