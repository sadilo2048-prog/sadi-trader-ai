export type TsetmcQuote = {
  status: "reachable" | "identity_mismatch" | "schema_unrecognized" | "unavailable";
  identityStatus: "matched" | "mismatch" | "not_echoed";
  requestedInsCode: string;
  returnedInsCode: string | null;
  instrumentId: string | null;
  companyIsin: string | null;
  symbol: string | null;
  last: number | null;
  close: number | null;
  open: number | null;
  yesterday: number | null;
  low: number | null;
  high: number | null;
  volume: number | null;
  turnover: number | null;
  tradeCount: number | null;
  sourceTimestampCandidate: string | null;
  sourceTimestampStatus: "candidate_unverified" | "not_provided" | "invalid";
};
export type TsetmcOrderBook = {
  status: "reachable" | "empty" | "schema_unrecognized" | "unavailable";
  bestBid: number | null;
  bestAsk: number | null;
  bidDepth: number | null;
  askDepth: number | null;
  imbalance: number | null;
  levels: Array<{ buyPrice: number | null; buyVolume: number | null; buyCount: number | null; sellPrice: number | null; sellVolume: number | null; sellCount: number | null }>;
};
export type TsetmcHistory = {
  status: "reachable" | "empty" | "schema_unrecognized" | "unavailable";
  candles: Array<{ timestampCandidate: string | null; open: number; high: number; low: number; close: number; volume: number }>;
  rejectedRows: number;
  adjustedHistoryVerified: false;
};
export type TsetmcClientType = {
  status: "reachable" | "schema_unrecognized" | "unavailable";
  individualBuyVolume: number | null;
  individualSellVolume: number | null;
  individualNetVolume: number | null;
  nonIndividualBuyVolume: number | null;
  nonIndividualSellVolume: number | null;
  nonIndividualNetVolume: number | null;
  individualBuyCount: number | null;
  individualSellCount: number | null;
  nonIndividualBuyCount: number | null;
  nonIndividualSellCount: number | null;
  sourceTimestamp: null;
  freshness: "unknown";
};
export type TsetmcEvidence = {
  status: "ready" | "partial" | "blocked";
  insCode: string;
  receivedAt: string;
  source: "TSETMC public CDN";
  quote: TsetmcQuote;
  orderBook: TsetmcOrderBook;
  history: TsetmcHistory;
  clientType: TsetmcClientType;
  tradeSignalsAllowed: false;
  notes: string[];
};
type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
type ClientOptions = { fetcher?: FetchLike; minIntervalMs?: number; cooldownMs?: number };
const BASE = "https://cdn.tsetmc.com/api";
function num(value: unknown): number | null {
  if (typeof value === "boolean" || value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(String(value).replace(/,/g, "").trim());
  return Number.isFinite(parsed) ? parsed : null;
}
function field(row: Record<string, unknown>, ...keys: string[]): number | null {
  for (const key of keys) { const value = num(row[key]); if (value !== null) return value; }
  return null;
}
function timestampCandidate(row: Record<string, unknown>): { value: string | null; status: TsetmcQuote["sourceTimestampStatus"] } {
  const date = String(row.dEven ?? "").replace(/\D/g, "");
  const time = String(row.hEven ?? "").replace(/\D/g, "").padStart(6, "0");
  if (!date && row.hEven === undefined) return { value: null, status: "not_provided" };
  if (!/^\d{8}$/.test(date) || row.hEven === undefined || row.hEven === null || row.hEven === "") return { value: null, status: "invalid" };
  const year=Number(date.slice(0,4)),month=Number(date.slice(4,6)),day=Number(date.slice(6,8));
  const hour=Number(time.slice(0,2)),minute=Number(time.slice(2,4)),second=Number(time.slice(4,6));
  const check=new Date(Date.UTC(year,month-1,day));
  if(check.getUTCFullYear()!==year||check.getUTCMonth()!==month-1||check.getUTCDate()!==day||hour>23||minute>59||second>59||!/^[0-9]{6}$/.test(time)){
    return {value:null,status:"invalid"};
  }
  return {value:`${date.slice(0,4)}-${date.slice(4,6)}-${date.slice(6,8)}T${time.slice(0,2)}:${time.slice(2,4)}:${time.slice(4,6)}+03:30`,status:"candidate_unverified"};
}
function emptyQuote(code:string,status:TsetmcQuote["status"]):TsetmcQuote{return{
 status,identityStatus:"not_echoed",requestedInsCode:code,returnedInsCode:null,instrumentId:null,companyIsin:null,
 symbol:null,last:null,close:null,open:null,yesterday:null,low:null,high:null,volume:null,turnover:null,tradeCount:null,
 sourceTimestampCandidate:null,sourceTimestampStatus:"not_provided",
};}
function emptyBook(status:TsetmcOrderBook["status"]):TsetmcOrderBook{return{
 status,bestBid:null,bestAsk:null,bidDepth:null,askDepth:null,imbalance:null,levels:[],
};}
function normalizeQuote(payload:unknown,code:string):TsetmcQuote{
 const row=payload&&typeof payload==="object"?(payload as Record<string,unknown>).closingPriceInfo:null;
 if(!row||typeof row!=="object")return emptyQuote(code,"schema_unrecognized");
 const r=row as Record<string,unknown>;
 const rawReturned=String(r.insCode??"").trim();
 const returned=!rawReturned||rawReturned==="0"?null:rawReturned;
 const identityStatus=returned===null?"not_echoed":returned===code?"matched":"mismatch";
 const time=timestampCandidate(r);
 return{
  ...emptyQuote(code,identityStatus==="mismatch"?"identity_mismatch":"reachable"),
  identityStatus,returnedInsCode:returned,
  instrumentId:String(r.instrumentID??r.insID??"").trim()||null,
  companyIsin:String(r.cIsin??"").trim()||null,
  symbol:String(r.lVal18AFC??"").trim()||null,
  last:field(r,"pDrCotVal"),close:field(r,"pClosing"),open:field(r,"priceFirst"),
  yesterday:field(r,"priceYesterday"),low:field(r,"priceMin"),high:field(r,"priceMax"),
  volume:field(r,"qTotTran5J"),turnover:field(r,"qTotCap"),tradeCount:field(r,"zTotTran"),
  sourceTimestampCandidate:time.value,sourceTimestampStatus:time.status,
 };
}
function normalizeBook(payload:unknown):TsetmcOrderBook{
 const rows=payload&&typeof payload==="object"?(payload as Record<string,unknown>).bestLimits:null;
 if(!Array.isArray(rows))return emptyBook("schema_unrecognized");
 if(!rows.length)return emptyBook("empty");
 const levels=rows.filter((x):x is Record<string,unknown>=>Boolean(x&&typeof x==="object")).map((r)=>({
  buyPrice:field(r,"pd"),buyVolume:field(r,"qd"),buyCount:field(r,"zd"),
  sellPrice:field(r,"po"),sellVolume:field(r,"qo"),sellCount:field(r,"zo"),
 }));
 const valid=levels.filter(x=>x.buyPrice!==null||x.sellPrice!==null);
 if(!valid.length)return emptyBook("schema_unrecognized");
 const bidDepth=valid.reduce((s,x)=>s+(x.buyVolume??0),0);
 const askDepth=valid.reduce((s,x)=>s+(x.sellVolume??0),0);
 const total=bidDepth+askDepth;
 return{
  status:"reachable",bestBid:valid[0].buyPrice,bestAsk:valid[0].sellPrice,
  bidDepth,askDepth,imbalance:total>0?(bidDepth-askDepth)/total:null,levels:valid,
 };
}
function normalizeHistory(payload:unknown,code:string):TsetmcHistory{
 const rows=payload&&typeof payload==="object"?(payload as Record<string,unknown>).closingPriceDaily:null;
 if(!Array.isArray(rows))return{status:"schema_unrecognized",candles:[],rejectedRows:0,adjustedHistoryVerified:false};
 const candles:TsetmcHistory["candles"]=[];let rejectedRows=0;
 for(const raw of rows){
  if(!raw||typeof raw!=="object"){rejectedRows++;continue;}
  const r=raw as Record<string,unknown>;
  const returned=String(r.insCode??"").trim();
  if(returned&&returned!==code){rejectedRows++;continue;}
  const open=field(r,"priceFirst"),high=field(r,"priceMax"),low=field(r,"priceMin"),close=field(r,"pClosing"),volume=field(r,"qTotTran5J");
  if(open===null||high===null||low===null||close===null||volume===null||open<=0||high<=0||low<=0||close<=0||volume<0||high<Math.max(open,close,low)||low>Math.min(open,close,high)){rejectedRows++;continue;}
  candles.push({timestampCandidate:timestampCandidate(r).value,open,high,low,close,volume});
 }
 candles.sort((a,b)=>(a.timestampCandidate??"").localeCompare(b.timestampCandidate??""));
 return{status:candles.length?"reachable":rows.length?"schema_unrecognized":"empty",candles,rejectedRows,adjustedHistoryVerified:false};
}
function normalizeClientType(payload:unknown):TsetmcClientType{
 const row=payload&&typeof payload==="object"?(payload as Record<string,unknown>).clientType:null;
 if(!row||typeof row!=="object")return{status:"schema_unrecognized",individualBuyVolume:null,individualSellVolume:null,individualNetVolume:null,nonIndividualBuyVolume:null,nonIndividualSellVolume:null,nonIndividualNetVolume:null,individualBuyCount:null,individualSellCount:null,nonIndividualBuyCount:null,nonIndividualSellCount:null,sourceTimestamp:null,freshness:"unknown"};
 const r=row as Record<string,unknown>;
 const ib=field(r,"buy_I_Volume"),is=field(r,"sell_I_Volume"),nb=field(r,"buy_N_Volume"),ns=field(r,"sell_N_Volume");
 if(ib===null||is===null)return{status:"schema_unrecognized",individualBuyVolume:null,individualSellVolume:null,individualNetVolume:null,nonIndividualBuyVolume:null,nonIndividualSellVolume:null,nonIndividualNetVolume:null,individualBuyCount:null,individualSellCount:null,nonIndividualBuyCount:null,nonIndividualSellCount:null,sourceTimestamp:null,freshness:"unknown"};
 return{status:"reachable",individualBuyVolume:ib,individualSellVolume:is,individualNetVolume:ib-is,nonIndividualBuyVolume:nb,nonIndividualSellVolume:ns,nonIndividualNetVolume:nb!==null&&ns!==null?nb-ns:null,individualBuyCount:field(r,"buy_CountI"),individualSellCount:field(r,"sell_CountI"),nonIndividualBuyCount:field(r,"buy_CountN"),nonIndividualSellCount:field(r,"sell_CountN"),sourceTimestamp:null,freshness:"unknown"};
}
function validateCode(value:string):string{const code=value.trim();if(!/^\d{1,20}$/.test(code))throw new Error("کد ابزار TSETMC باید فقط شامل عدد باشد.");return code;}

export class TsetmcClient{
 private fetcher:FetchLike;private minIntervalMs:number;private cooldownMs:number;private queue:Promise<void>=Promise.resolve();private last=0;private blockedUntil=0;private cache=new Map<string,{expires:number,value:unknown}>();
 constructor(options:ClientOptions={}){this.fetcher=options.fetcher??fetch;this.minIntervalMs=options.minIntervalMs??1000;this.cooldownMs=options.cooldownMs??30000;}
 private async get(path:string,ttl:number):Promise<unknown>{
  const url=`${BASE}/${path}`;const cached=this.cache.get(url);if(cached&&cached.expires>Date.now())return cached.value;
  let release!:()=>void;const prev=this.queue;this.queue=new Promise<void>(resolve=>{release=resolve;});await prev;
  try{
   const now=Date.now();if(now<this.blockedUntil)throw new Error(`TSETMC به دلیل محدودیت درخواست متوقف است؛ ${Math.ceil((this.blockedUntil-now)/1000)} ثانیه صبر کنید.`);
   const wait=Math.max(0,this.minIntervalMs-(now-this.last));if(wait)await new Promise(resolve=>setTimeout(resolve,wait));
   const response=await this.fetcher(url,{headers:{Accept:"application/json, text/plain, */*","User-Agent":"SADI-TRADER-AI/0.6.0"}});
   this.last=Date.now();if(response.status===429){this.blockedUntil=Date.now()+this.cooldownMs;throw new Error("TSETMC پاسخ ۴۲۹ داد؛ تلاش مجدد خودکار انجام نمی‌شود.");}
   if(response.status===403)throw new Error("دسترسی به منبع TSETMC رد شد.");
   if(!response.ok)throw new Error(`TSETMC HTTP ${response.status}`);
   const value=await response.json();this.cache.set(url,{expires:Date.now()+ttl,value});return value;
  }finally{release();}
 }
 async fetchEvidence(insCode:string,historyDays=120):Promise<TsetmcEvidence>{
  const code=validateCode(insCode);
  const [quoteRaw,bookRaw,historyRaw,clientRaw]=await Promise.all([
   this.get(`ClosingPrice/GetClosingPriceInfo/${code}`,15000),
   this.get(`BestLimits/${code}`,5000),
   this.get(`ClosingPrice/GetClosingPriceDailyList/${code}/${Math.max(1,Math.min(1500,Math.trunc(historyDays)))}`,6*60*60_000),
   this.get(`ClientType/GetClientType/${code}/1/0`,60000),
  ]);
  const receivedAt=new Date().toISOString();
  const quote=normalizeQuote(quoteRaw,code),orderBook=normalizeBook(bookRaw),history=normalizeHistory(historyRaw,code),clientType=normalizeClientType(clientRaw);
  const identityOk=quote.identityStatus==="matched";
  const ready=identityOk&&quote.status==="reachable"&&orderBook.status==="reachable"&&history.status==="reachable";
  return{
   status:ready?"ready":quote.identityStatus==="mismatch"?"blocked":"partial",
   insCode:code,receivedAt,source:"TSETMC public CDN",quote,orderBook,history,clientType,tradeSignalsAllowed:false,
   notes:[
    "زمان دریافت گوشی با زمان منبع یکسان نیست.",
    "dEven/hEven فقط candidate_unverified است و تازگی قطعی را اثبات نمی‌کند.",
    "تاریخچه این endpoint تعدیل‌شده نیست؛ برای تحلیل میان‌مدت و بلندمدت باید رویدادهای شرکتی و تاریخچه تعدیل‌شده تأیید شوند.",
    "داده حقیقی/حقوقی حجم معامله است، نه جریان نقدی ریالی.",
    "این خروجی شواهد خام است و سیگنال خرید/فروش تولید نمی‌کند.",
   ],
  };
 }
}
export const tsetmcClient=new TsetmcClient();
