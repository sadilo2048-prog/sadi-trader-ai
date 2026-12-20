import {
  assessSnapshotRecency,
  classifyMarketWatchInstrument,
  compareTseMarketWatch,
} from "./data-integrity";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

const tse = [
  {
    instrumentName: "فملی",
    lastPrice: { value: 100, state: 0 },
    closingPrice: { value: 99, state: 0 },
    tradeVolume: { value: 1000, state: 0 },
    tradeValue: { value: 99000, state: 0 },
    tradeCount: { value: 10, state: 0 },
  },
  {
    instrumentName: "خودرو",
    lastPrice: { value: 200, state: 0 },
    closingPrice: { value: 198, state: 0 },
    tradeVolume: { value: 2000, state: 0 },
    tradeValue: { value: 396000, state: 0 },
    tradeCount: { value: 20, state: 0 },
  },
];
const market = [
  { lva: "فملی", pdv: 100, pcl: 99, qtj: 1000, qtc: 99000, ztt: 10 },
  { lva: "خودرو", pdv: 201, pcl: 198, qtj: 2000, qtc: 396000, ztt: 0 },
];
const diagnostics = compareTseMarketWatch(tse, market);
assert(diagnostics[0].includes("2 نماد"), "two exact normalized symbols should be matched");
assert(diagnostics.some((line) => line.includes("آخرین قیمت") && line.includes("برابر دقیق=1") && line.includes("متفاوت=1")), "price differences should be reported");
assert(diagnostics.some((line) => line.includes("تعداد معاملات") && line.includes("متفاوت=1")), "zero activity must be compared, not treated as missing");

assert(classifyMarketWatchInstrument("شرکت سهامی نمونه") === "سایر / نامشخص", "generic corporate سهامی wording must not imply ETF");
assert(classifyMarketWatchInstrument("صندوق سهامی نمونه") === "صندوق / ETF", "explicit fund wording should classify as ETF");
assert(classifyMarketWatchInstrument("اختیار خرید نمونه") === "اختیار معامله", "options should be classified");

const sourceMs = Date.UTC(2026, 11, 20, 19, 10, 0) - 210 * 60 * 1000;
assert(assessSnapshotRecency("2026/12/20", "19:10:00", sourceMs + 60_000).status === "recent", "one-minute-old Tehran snapshot should be recent");
assert(assessSnapshotRecency("2026/12/20", "19:10:00", sourceMs + 16 * 60_000).status === "older", "older-than-threshold snapshot should be older");
assert(assessSnapshotRecency("2026/12/20", "19:10:00", sourceMs - 5 * 60_000).status === "future", "future snapshot should be flagged");
assert(assessSnapshotRecency("0", "19:10:00", sourceMs).status === "unknown", "invalid source date must remain unknown");
console.log("Data integrity tests passed");
