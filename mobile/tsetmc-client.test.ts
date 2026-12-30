import { TsetmcClient } from "./tsetmc-client";
function assert(condition:unknown,message:string):asserts condition{if(!condition)throw new Error(message);}
const quote={closingPriceInfo:{insCode:"12345",instrumentID:"IRO1TEST0001",cIsin:"IRO1COMPANY0001",lVal18AFC:"تست",pDrCotVal:1010,pClosing:1000,priceFirst:990,priceYesterday:980,priceMin:970,priceMax:1020,qTotTran5J:5000,qTotCap:5000000,zTotTran:50,dEven:20261223,hEven:93105}};
const book={bestLimits:[{zd:3,qd:1000,pd:1000,po:1010,qo:900,zo:2},{zd:4,qd:2000,pd:990,po:1020,qo:1200,zo:3}]};
const history={closingPriceDaily:[{insCode:"12345",dEven:20261223,hEven:93105,priceFirst:990,priceMax:1020,priceMin:970,pClosing:1000,qTotTran5J:5000}]};
const flow={clientType:{buy_I_Volume:1000,sell_I_Volume:600,buy_N_Volume:500,sell_N_Volume:900,buy_CountI:20,sell_CountI:15,buy_CountN:2,sell_CountN:3}};
const responses=[quote,book,history,flow];let calls=0;
const client=new TsetmcClient({minIntervalMs:0,fetcher:async(url)=>{const index=url.includes("ClosingPrice/GetClosingPriceInfo")?0:url.includes("BestLimits")?1:url.includes("GetClosingPriceDailyList")?2:3;calls++;return new Response(JSON.stringify(responses[index]),{status:200,headers:{"Content-Type":"application/json"}});}});
async function run(){
 const result=await client.fetchEvidence("12345");
 assert(result.status==="ready","matching quote, order book and history should be ready as evidence");
 assert(result.quote.identityStatus==="matched"&&result.quote.companyIsin==="IRO1COMPANY0001","instrument and company IDs should remain separate");
 assert(result.quote.sourceTimestampCandidate?.endsWith("+03:30")&&result.quote.sourceTimestampStatus==="candidate_unverified","event timestamp must remain unverified");
 assert(result.orderBook.bestBid===1000&&result.orderBook.bestAsk===1010,"best limits should be normalized");
 assert(result.orderBook.bidDepth===3000&&result.orderBook.askDepth===2100,"order-book depth should be aggregated");
 assert(result.history.candles.length===1&&!result.history.adjustedHistoryVerified,"history must be explicitly unadjusted");
 assert(result.clientType.individualNetVolume===400&&result.clientType.nonIndividualNetVolume===-400,"individual/non-individual net volume should be computed");
 assert(result.clientType.freshness==="unknown","client type freshness must remain unknown without timestamp");
 assert(result.tradeSignalsAllowed===false,"raw data adapter must never create signals");
 const mismatch=new TsetmcClient({minIntervalMs:0,fetcher:async(url)=>new Response(JSON.stringify(url.includes("GetClosingPriceInfo")?{closingPriceInfo:{insCode:"999"}}:url.includes("BestLimits")?{bestLimits:[]} :url.includes("GetClosingPriceDailyList")?{closingPriceDaily:[]}:{clientType:{}}),{status:200})});
 const bad=await mismatch.fetchEvidence("12345");
 assert(bad.status==="blocked"&&bad.quote.identityStatus==="mismatch","mismatched identity must block evidence");
 const sentinel=new TsetmcClient({minIntervalMs:0,fetcher:async(url)=>new Response(JSON.stringify(url.includes("GetClosingPriceInfo")?{closingPriceInfo:{insCode:"0"}}:url.includes("BestLimits")?{bestLimits:[]}:url.includes("GetClosingPriceDailyList")?{closingPriceDaily:[]}:{clientType:{}}),{status:200})});
 const zeroEcho=await sentinel.fetchEvidence("12345");
 assert(zeroEcho.quote.identityStatus==="not_echoed"&&zeroEcho.quote.returnedInsCode===null,"zero InsCode is a missing identity echo, not a different instrument");
 let invalid=false;try{await client.fetchEvidence("12abc");}catch{invalid=true;}
 assert(invalid,"invalid instrument code must be rejected");
 assert(calls===4,"all four endpoint responses should be fetched once");
 console.log("TSETMC client tests passed");
}
void run();
