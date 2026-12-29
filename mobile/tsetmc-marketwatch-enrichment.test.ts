import { enrichMarketWatchTimestamps } from "./tsetmc-marketwatch-enrichment";

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const marketRows = [
  { lva: "فملی", insCode: "100", pcl: 1200, dEven: 0, hEven: "11:00:00" },
  { lva: "وبملت", insCode: "200", pcl: 900, dEven: 0, hEven: "11:01:00" },
  { lva: "نوری", insCode: "300", pcl: 800, dEven: 20261229, hEven: 110200 },
];

const dailyRows = [
  { insCode: "100", pClosing: 1200, dEven: 20261229, hEven: 123000 },
  { insCode: "200", pClosing: 901, dEven: 20261229, hEven: 123000 },
  { insCode: "300", pClosing: 800, dEven: 20261229, hEven: 123000 },
];

const result = enrichMarketWatchTimestamps(marketRows, dailyRows);
assert(result.stats.fallbackApplied === 1, "only exact instrument and positive closing-price matches may use fallback date");
assert(result.stats.priceMismatch === 1, "price mismatch must be counted and must not borrow a timestamp");
assert(result.rows[0].dEven === 20261229, "matched fallback must attach the daily-all event date");
assert(result.rows[1].dEven === 0, "mismatched price must retain original missing date");
assert(result.rows[2].dEven === 20261229, "an existing MarketWatch date must remain untouched");

const duplicate = enrichMarketWatchTimestamps(
  [{ lva: "فملی", insCode: "100", pcl: 1200, dEven: 0, hEven: "11:00:00" }],
  [
    { insCode: "100", pClosing: 1200, dEven: 20261229, hEven: 123000 },
    { insCode: "100", pClosing: 1200, dEven: 20261228, hEven: 123000 },
  ],
);
assert(duplicate.stats.ambiguousDailyIds === 1 && duplicate.rows[0].dEven === 0, "ambiguous instrument IDs must block timestamp fallback");

console.log("TSETMC timestamp enrichment tests passed");
