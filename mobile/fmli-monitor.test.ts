import {
  appendUniqueObservation, deduplicateObservationHistory, assessFmliMonitor, assessSymbolMonitor, buildFmliObservation,
  buildSymbolMonitorReport, buildSymbolObservation,
} from "./fmli-monitor";
import { normalizeMarketWatchRows } from "./marketwatch";

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
const row = (symbol: string, last: number, volume: number, turnover: number) => normalizeMarketWatchRows([{
  lva: symbol, pdv: last, pcl: last, qtj: volume, qtc: turnover, ztt: 100,
}])[0];
const first = buildFmliObservation([row("فملی", 32000, 1000, 32000000)], "2026-12-29T06:00:00.000Z");
const next = buildFmliObservation([row("فملی", 31600, 1500, 47500000)], "2026-12-29T06:05:00.000Z");
assert(first !== null && next !== null, "FMLI rows should produce observations");
const assessment = assessFmliMonitor(next, [first]);
assert(assessment.priceChangePct !== null && Math.abs(assessment.priceChangePct + 1.25) < 0.001, "price change must be calculated against previous snapshot");
assert(assessment.volumeDelta === 500, "same-session cumulative volume delta must be calculated");
assert(assessment.turnoverDelta === 15500000, "same-session cumulative turnover delta must be calculated");
assert(assessment.elapsedMs === 5 * 60 * 1000, "elapsed time must be calculated");
assert(assessment.volumePerMinute === 100, "volume rate must be normalized by elapsed minutes");
assert(assessment.status === "attention" && assessment.alerts.some((item) => item.includes("افت قیمت")), "price decline should create an attention alert");
assert(assessment.limitations.some((item) => item.includes("جریان خالص پول حقیقی ناموجود")), "missing retail-flow source must be explicit");
const ambiguous = buildFmliObservation([row("فملی", 32000, 1, 1), row("فملی", 32100, 2, 2)], "2026-12-29T06:00:00.000Z");
assert(ambiguous === null, "ambiguous ticker rows must be rejected");
const newDay = buildFmliObservation([row("فملی", 31500, 10, 1000)], "2026-12-30T06:00:00.000Z");
assert(newDay !== null && assessFmliMonitor(newDay, [first]).volumeDelta === null, "volume reset across market days must not be interpreted as negative flow");

const steelFirst = buildSymbolObservation([row("فولاد", 2500, 10000, 25000000)], "فولاد", "2026-12-29T06:00:00.000Z");
const steelNext = buildSymbolObservation([row("فولاد", 2550, 12000, 30600000)], "فولاد", "2026-12-29T06:05:00.000Z");
assert(steelFirst !== null && steelNext !== null, "custom symbols should be supported");
const steelAssessment = assessSymbolMonitor(steelNext, [steelFirst]);
assert(steelAssessment.priceChangePct !== null && steelAssessment.priceChangePct > 1.9, "custom-symbol price changes should be calculated independently");
const report = buildSymbolMonitorReport("فولاد", [steelFirst, steelNext], steelAssessment);
assert(report.includes("فولاد") && report.includes("تاریخچه نمونه‌ها") && report.includes("محدودیت‌ها"), "full report must include symbol, history and limitations");
assert(report.includes("2550") || report.includes("۲٬۵۵۰"), "full report must include latest observation values");
assert(report.includes("طبقه‌بندی رفتاری") && report.includes("فاصله زمانی دو نمونه"), "report must expose classification and elapsed-time metrics");
assert(buildSymbolObservation([row("فملی", 1, 1, 1)], "فولاد", "2026-12-29T06:00:00.000Z") === null, "a different symbol must not be recorded under the selected symbol");

const duplicate = buildSymbolObservation([row("فولاد", 2550, 12000, 30600000)], "فولاد", "2026-12-29T06:05:30.000Z");
assert(duplicate !== null, "duplicate fixture should be created");
const deduped = appendUniqueObservation([steelFirst, steelNext], duplicate);
assert(deduped.duplicate && deduped.history.length === 2, "identical snapshots within 90 seconds must be skipped");
assert(deduplicateObservationHistory([steelFirst, steelNext, duplicate]).length === 2, "legacy history migration must remove existing near-identical snapshots");
const laterStable = buildSymbolObservation([row("فولاد", 2550, 12000, 30600000)], "فولاد", "2026-12-29T06:10:30.000Z");
assert(laterStable !== null && !appendUniqueObservation([steelFirst, steelNext], laterStable).duplicate, "unchanged later samples must remain as stability evidence");

function obs(symbol: string, time: string, last: number, volume: number, turnover: number) {
  const result = buildSymbolObservation([row(symbol, last, volume, turnover)], symbol, time);
  assert(result !== null, "classification fixture should be created");
  return result;
}
const baseline = [
  obs("وبملت", "2026-12-29T06:00:00.000Z", 100, 1000, 1000),
  obs("وبملت", "2026-12-29T06:05:00.000Z", 100, 2000, 2000),
  obs("وبملت", "2026-12-29T06:10:00.000Z", 100, 3000, 3000),
];
const accumulation = assessSymbolMonitor(obs("وبملت", "2026-12-29T06:15:00.000Z", 102, 6000, 6000), baseline);
assert(accumulation.activityRatio !== null && Math.abs(accumulation.activityRatio - 3) < 0.001, "activity must be compared with the median per-minute baseline");
assert(accumulation.classification === "possible_accumulation", "higher activity with rising price should be labelled possible accumulation");
const distribution = assessSymbolMonitor(obs("وبملت", "2026-12-29T06:15:00.000Z", 98, 6000, 6000), baseline);
assert(distribution.classification === "possible_distribution", "higher activity with falling price should be labelled possible distribution");
const normal = assessSymbolMonitor(obs("وبملت", "2026-12-29T06:15:00.000Z", 100, 4000, 4000), baseline);
assert(normal.classification === "normal_turnover", "activity near baseline should be labelled normal turnover");
const flatHigh = assessSymbolMonitor(obs("وبملت", "2026-12-29T06:15:00.000Z", 100, 6000, 6000), baseline);
assert(flatHigh.classification === "insufficient", "high activity without price direction must not be called accumulation or distribution");
const tenMinute = assessSymbolMonitor(obs("وبملت", "2026-12-29T06:20:00.000Z", 102, 7000, 7000), baseline);
assert(tenMinute.elapsedMs === 10 * 60 * 1000 && tenMinute.turnoverPerMinute === 400, "irregular intervals must be normalized by actual elapsed time");

const invalidSource = { ...steelNext, sourceTimestamp: null, sourceTimestampStatus: "invalid" as const };
assert(assessSymbolMonitor(invalidSource, [steelFirst]).sourceFreshness === "invalid", "invalid source time must remain visibly invalid");
const unavailableSource = { ...steelNext, sourceTimestamp: null, sourceTimestampStatus: "not_provided" as const };
assert(assessSymbolMonitor(unavailableSource, [steelFirst]).sourceFreshness === "unavailable", "missing source time must not be presented as fresh");
console.log("Symbol monitor intelligence tests passed");
