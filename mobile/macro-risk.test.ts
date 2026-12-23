import { assessMacroRiskContext, type MacroObservation } from "./macro-risk";
function assert(condition:unknown,message:string):asserts condition{if(!condition)throw new Error(message);}
const now=Date.parse("2026-12-23T09:30:00Z");
function rows(sp:number,ndx:number,vix:number,vixChange:number):MacroObservation[]{const timestamp=new Date(now-60000).toISOString();return[
 {instrument:"SP500",value:6000,changePct:sp,timestamp,source:"provider-a",sourceVerified:true},
 {instrument:"NASDAQ100",value:22000,changePct:ndx,timestamp,source:"provider-a",sourceVerified:true},
 {instrument:"VIX",value:vix,changePct:vixChange,timestamp,source:"provider-b",sourceVerified:true},
 {instrument:"USD_IRR",value:700000,changePct:2.5,timestamp,source:"fx-feed",sourceVerified:true},
 {instrument:"BRENT",value:75,changePct:5.5,timestamp,source:"commodity-feed",sourceVerified:true},
];}
const riskOff=assessMacroRiskContext(rows(-1.5,-2,32,12),now);
assert(riskOff.riskState==="risk_off"&&riskOff.riskBudgetMultiplier===0.5,"global risk-off should reduce risk budget");
assert(riskOff.currencyStress===true&&riskOff.commodityShock===true,"FX and commodity shocks should be separate flags");
const riskOn=assessMacroRiskContext(rows(1,0.8,17,-6),now);
assert(riskOn.riskState==="risk_on"&&riskOn.riskBudgetMultiplier===1,"broad equity strength and falling VIX may classify risk-on");
const missing=assessMacroRiskContext(rows(-1,-1,30,1).filter(x=>x.instrument!=="VIX"),now);
assert(missing.riskState==="unknown"&&missing.riskBudgetMultiplier===null,"missing VIX must remain unknown");
const stale=assessMacroRiskContext(rows(1,1,15,-1).map(x=>({...x,timestamp:new Date(now-48*3600000).toISOString()})),now);
assert(stale.status==="unknown","stale global data must not be used");
const unverified=assessMacroRiskContext(rows(1,1,15,-1).map(x=>({...x,sourceVerified:false})),now);
assert(unverified.status==="unknown","unverified sources must be excluded");
console.log("Macro risk tests passed");
