import {
  fetchCodalWatchlist,
  fetchTsetmcMarketOverview,
  TSETMC_MARKET_OVERVIEW_ENDPOINT,
} from "./market-intelligence-sources";
import type { CodalSearchResult } from "./codal-client";

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function response(body: string, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, text: async () => body } as Response;
}

async function run() {
  const overview = await fetchTsetmcMarketOverview(
    async (url) => {
      assert(url === TSETMC_MARKET_OVERVIEW_ENDPOINT, "must call TSETMC MarketOverview endpoint");
      return response(JSON.stringify({ marketOverview: {
        indexLastValue: 2_500_000, indexChange: 12_300,
        indexEqualWeightedLastValue: 800_000, indexEqualWeightedChange: -1200,
        marketValue: 90_000_000, marketState: "Open",
      } }));
    },
    () => new Date("2026-12-29T10:00:00.000Z"),
  );
  assert(overview.status === "reachable", "valid market overview should be reachable");
  assert(overview.indexLastValue === 2_500_000 && overview.indexChange === 12_300, "index fields must be normalized");
  assert(overview.freshness === "unknown" && overview.sourceTimestampCandidate === null, "phone receive time must never be invented as source time");

  const schemaFailure = await fetchTsetmcMarketOverview(async () => response(JSON.stringify({ unexpected: [] })));
  assert(schemaFailure.status === "schema_unrecognized", "unknown response schemas must be explicit");

  const blocked = await fetchTsetmcMarketOverview(async () => response("blocked", 403));
  assert(blocked.status === "unavailable" && blocked.httpStatus === 403, "HTTP failures must be explicit");

  const visited: string[] = [];
  const codal = await fetchCodalWatchlist(["فملی", "وبملت", "فملی"], async (symbol) => {
    visited.push(symbol);
    return {
      status: "ok", symbol, total: 2, page: 1, letters: [], receivedAt: "2026-12-29T10:00:00.000Z", error: null,
    } satisfies CodalSearchResult;
  });
  assert(visited.join(",") === "فملی,وبملت", "Codal scan must deduplicate symbols and query sequentially");
  assert(codal.length === 2 && codal.every((item) => item.status === "ok"), "Codal evidence must be retained per symbol");

  let detailReads = 0;
  const withDetail = await fetchCodalWatchlist(["فملی"], async (symbol) => ({
    status: "ok", symbol, total: 1, page: 1,
    letters: [{
      tracingNo: 123, symbol, company: "شرکت نمونه", title: "گزارش فعالیت ماهانه",
      sentAt: "1405/10/09", publishedAt: null, letterCode: "ن-۳۰",
      url: "https://www.codal.ir/Report/123", pdfUrl: null, excelUrl: null,
      hasHtml: true, hasAttachment: false, underSupervision: false,
    }],
    receivedAt: "2026-12-29T10:00:00.000Z", error: null,
  }), 20, async (tracingNo) => {
    detailReads += 1;
    assert(tracingNo === 123, "Codal detail lookup must use the exact tracing number");
    return {
      status: "ok", letter: {
        tracingNo: 123, symbol: "فملی", company: "شرکت نمونه", title: "گزارش فعالیت ماهانه",
        sentAt: "1405/10/09", publishedAt: null, letterCode: "ن-۳۰",
        url: "https://www.codal.ir/Report/123", pdfUrl: null, excelUrl: null,
        hasHtml: true, hasAttachment: false, underSupervision: false,
      },
      reportTitle: "گزارش فعالیت ماهانه", periodMonths: 1, periodEnd: "1405/09/30",
      audited: false, unitNote: "میلیون ریال", sheets: [], tables: [{ title: "فروش", rows: ["مبلغ فروش"] }],
      text: "متن گزارش", truncated: false, error: null,
    };
  });
  assert(detailReads === 1 && withDetail[0].details[0]?.tables.length === 1, "latest Codal report tables must be fetched and retained per symbol");

  let detailCapReads = 0;
  const manySymbols = await fetchCodalWatchlist(
    ["1", "2", "3", "4", "5", "6", "7"],
    async (symbol) => ({
      status: "ok", symbol, total: 1, page: 1,
      letters: [{
        tracingNo: Number(symbol), symbol, company: "نمونه", title: "اطلاعیه",
        sentAt: "1405/10/09", publishedAt: null, letterCode: "ن-۳۰",
        url: "https://www.codal.ir/", pdfUrl: null, excelUrl: null,
        hasHtml: true, hasAttachment: false, underSupervision: false,
      }],
      receivedAt: "now", error: null,
    }),
    20,
    async () => { detailCapReads += 1; return null; },
  );
  assert(detailCapReads === 6 && manySymbols[6].detailError?.includes("6 نماد اول") === true, "latest full Codal details must be capped while all symbol notice metadata remains available");
  assert(manySymbols.length === 7 && manySymbols.every((item) => item.status === "ok"), "Codal notice metadata must still cover every selected symbol");

  const capped = await fetchCodalWatchlist(["A", "B", "C"], async (symbol) => ({
    status: "ok", symbol, total: 0, page: 1, letters: [], receivedAt: "now", error: null,
  }), 2);
  assert(capped[2].status === "skipped", "symbols beyond the safety cap must be visibly marked skipped");

  console.log("Unified TSETMC and Codal source tests passed");
}

void run();
