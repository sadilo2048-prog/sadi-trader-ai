import {
  assessFmliMonitor, assessSymbolMonitor, buildFmliObservation, buildSymbolMonitorReport, buildSymbolObservation,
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
assert(buildSymbolObservation([row("فملی", 1, 1, 1)], "فولاد", "2026-12-29T06:00:00.000Z") === null, "a different symbol must not be recorded under the selected symbol");
console.log("Symbol monitor and full-report tests passed");
