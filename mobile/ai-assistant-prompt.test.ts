import { buildMarketAssistantMessages, type AssistantEvidence } from "./ai-assistant-prompt";
function assert(condition:unknown,message:string):asserts condition{if(!condition)throw new Error(message);}
const evidence:AssistantEvidence={
 generatedAt:"2026-12-23T09:30:00+03:30",marketDataStatus:"partial",
 sourceObservations:[{source:"TSETMC",receivedAt:"2026-12-23T09:30:00+03:30",sourceTimestamp:null,identityVerified:false,status:"unverified"}],
 limitations:["timestamp منبع تأیید نشده"],
 marketFeatures:[{agahVisiblePageCollection:{portfolioAnalysis:{coverage:{status:"partial",completeAccountScan:false},totalPortfolioValue:null,warnings:["مانده نقدی ناموجود است"]}}}],
 marketRegime:{regime:"unknown",allowNewCandidates:false},buyAnalyses:[],positionReviews:[],
};
const messages=buildMarketAssistantMessages("کدام سهم را بخرم؟",evidence);
assert(messages.length===2&&messages[0].role==="system","system and user messages should be created");
assert(messages[0].content.includes("قیمت، زمان، حجم")&&messages[0].content.includes("خودداری کن"),"system prompt must prohibit invented signals");
assert(messages[1].content.includes("timestamp منبع تأیید نشده"),"evidence limitations must reach the model");
assert(messages[1].content.includes("TSETMC"),"source observations must reach the model");
assert(messages[1].content.includes("\\\"totalPortfolioValue\\\":null"),"unknown portfolio totals must reach the model as null");
assert(messages[1].content.includes("completeAccountScan"),"portfolio coverage metadata must reach the model");
assert(messages[0].content.includes("مقادیر null") && messages[0].content.includes("پرتفوی"),"system prompt must prohibit inventing missing portfolio values");
assert(!messages[0].content.includes("TSETMC"),"external source content must not be injected into system instructions");
assert(buildMarketAssistantMessages("  ",evidence)[1].content.includes("وضعیت بازار"),"empty question should use a safe default");
assert(buildMarketAssistantMessages("x".repeat(3000),evidence)[1].content.length<5000,"question length must be bounded");
console.log("AI assistant prompt tests passed");
