import {
  appendOrderFlowSnapshot,
  buildOrderFlowReport,
  compareOrderFlowSnapshots,
  parseAgahOrderFlowSnapshot,
  summarizeOrderFlowPressure,
} from "./order-flow";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const first = parseAgahOrderFlowSnapshot({
  title: "آساتریدر | جزئیات نماد",
  url: "https://mobile.agah.com/auth/instrument/IRO1MSMI0001",
  capturedAt: "2026-12-30T07:57:46.944Z",
  text: "جزئیات نماد 1 فملی (بورس) قیمت پایانی 34,860 قیمت آخرین معامله 34,700 آستانه پایین 31,640 آستانه بالا 34,960 بازه روز 34,960 - 34,000 بیشتر عمق بازار فملی بورس آستانه پایین 31,640 آستانه بالا 34,960 قیمت حجم تعداد 34,960 43,376,373 1,559 34,950 5,270,066 161 34,940 741,855 41",
  tables: [],
});
assert(first !== null, "visible order book should be parsed");
assert(first.symbol === "فملی", "symbol should be extracted");
assert(first.instrumentId === "IRO1MSMI0001", "instrument id should be extracted from the URL");
assert(first.lastTrade === 34700 && first.closingPrice === 34860, "quote values should be parsed");
assert(first.levels.length === 3, "all visible depth rows should be parsed");
assert(first.levels[0].price === 34960 && first.levels[0].volume === 43376373, "large wall volume should be parsed");
assert(first.levels[0].side === "ask", "side should be inferred as ask when above last trade");
assert(first.sideInference === "price_vs_last_trade_heuristic", "side inference must be marked heuristic");

const second = parseAgahOrderFlowSnapshot({
  title: "آساتریدر | جزئیات نماد",
  url: "https://mobile.agah.com/auth/instrument/IRO1MSMI0001",
  capturedAt: "2026-12-30T07:59:44.275Z",
  text: "جزئیات نماد 1 فملی (بورس) قیمت آخرین معامله 34,700 قیمت پایانی 34,860 عمق بازار فملی بورس قیمت حجم تعداد 34,750 553,997 14 34,740 80,515 6 34,700 390,367 6 34,650 907,675 49",
  tables: [],
});
assert(second !== null, "second visible order book should be parsed");
const appended = appendOrderFlowSnapshot([first], second);
assert(appended.length === 2, "snapshots should be retained separately");
const changes = compareOrderFlowSnapshots(first, second);
assert(changes.some((item) => item.price === 34960 && item.status === "not_visible"), "missing levels must be described only as not visible");
assert(changes.some((item) => item.price === 34750 && item.status === "new"), "new visible levels should be identified");
assert(summarizeOrderFlowPressure(second).bidToAskRatio === null, "one-sided visible book must not produce a pressure ratio");
assert(buildOrderFlowReport(appended, "فملی").includes("ناپدیدشدن سطح"), "report must preserve disappearance limitation");
assert(appendOrderFlowSnapshot(appended, second).length === 2, "same snapshot id should not duplicate");
assert(parseAgahOrderFlowSnapshot({
  title: "صفحه دیگر",
  url: "https://mobile.agah.com/auth/portfolio",
  capturedAt: "2026-12-30T08:00:00.000Z",
  text: "بدون عمق بازار",
  tables: [],
}) === null, "non-instrument pages without depth should be ignored");


const nouri = parseAgahOrderFlowSnapshot({
  title: "آساتریدر | جزئیات نماد",
  url: "https://mobile.agah.com/auth/instrument/IRO1MNOR0001",
  capturedAt: "2026-12-30T08:00:00.000Z",
  text: "جزئیات نماد 1 نوری (بورس) قیمت آخرین معامله 25,000 عمق بازار نوری بورس قیمت حجم تعداد 25,100 100,000 10 24,900 200,000 20",
  tables: [],
});
assert(nouri !== null, "another symbol should be parsed");
const multiSymbolReport = buildOrderFlowReport([...appended, nouri]);
assert(multiSymbolReport.includes("فملی") && multiSymbolReport.includes("نوری"), "combined report must keep separate symbol groups");

console.log("Order flow tests passed");
