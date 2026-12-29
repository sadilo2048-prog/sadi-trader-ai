import { assessFmliMonitor, buildFmliObservation } from "./fmli-monitor";
import { normalizeMarketWatchRows } from "./marketwatch";

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const row = (last: number, volume: number, turnover: number) => normalizeMarketWatchRows([{
  lva: "فملی", pdv: last, pcl: last, qtj: volume, qtc: turnover, ztt: 100,
}])[0];
const first = buildFmliObservation([row(32000, 1000, 32000000)], "2026-12-29T06:00:00.000Z");
const next = buildFmliObservation([row(31600, 1500, 47500000)], "2026-12-29T06:05:00.000Z");
assert(first !== null && next !== null, "FMLI rows should produce observations");
const assessment = assessFmliMonitor(next, [first]);
assert(assessment.priceChangePct !== null && Math.abs(assessment.priceChangePct + 1.25) < 0.001, "price change must be calculated against previous snapshot");
assert(assessment.volumeDelta === 500, "same-session cumulative volume delta must be calculated");
assert(assessment.turnoverDelta === 15500000, "same-session cumulative turnover delta must be calculated");
assert(assessment.status === "attention" && assessment.alerts.some((item) => item.includes("افت قیمت")), "price decline should create an attention alert");
assert(assessment.limitations.some((item) => item.includes("جریان خالص پول حقیقی ناموجود")), "missing retail-flow source must be explicit");
const ambiguous = buildFmliObservation([row(32000, 1, 1), row(32100, 2, 2)], "2026-12-29T06:00:00.000Z");
assert(ambiguous === null, "ambiguous ticker rows must be rejected");
const newDay = buildFmliObservation([row(31500, 10, 1000)], "2026-12-30T06:00:00.000Z");
assert(newDay !== null && assessFmliMonitor(newDay, [first]).volumeDelta === null, "volume reset across market days must not be interpreted as negative flow");
console.log("FMLI monitor tests passed");
