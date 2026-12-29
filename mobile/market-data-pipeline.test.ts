import { fetchMarketSnapshot, TSETMC_DAILY_ALL_ENDPOINT, TSETMC_MARKET_OVERVIEW_ENDPOINT, TSETMC_MARKETWATCH_ENDPOINT } from "./market-data-pipeline";

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function response(body: string, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => body,
  } as Response;
}

async function run() {
  const fixedNow = () => new Date("2026-12-26T08:00:00.000Z");
  const payload = {
    marketWatch: [
      { lva: "فملی", lvc: "سهام", insCode: "123", pdv: 1200, pcl: 1190, ztt: 12, qtj: 100, qtc: 120000 },
      { lva: "فملی", lvc: "سهام", insCode: "123", pdv: 1200, pcl: 1190, ztt: 12, qtj: 100, qtc: 120000 },
      { lva: "نوری", lvc: "سهام", insCode: "456", pdv: 2200, pcl: 2190, dEven: "20261226", hEven: "11:00:00" },
      { lva: "نماد-فقط-ساعت", insCode: "789", pdv: 500, pcl: 490, dEven: 0, hEven: "11:02:03" },
    ],
  };
  const ready = await fetchMarketSnapshot({
    fetcher: async (url, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      assert(headers.Referer === "https://www.tsetmc.com/", "request must include the official TSETMC referer");
      if (url === TSETMC_MARKETWATCH_ENDPOINT) {
        assert(headers["User-Agent"] === "SADI-TRADER-AI/0.7.2", "MarketWatch request must identify the app consistently");
        return response(JSON.stringify(payload));
      }
      if (url === TSETMC_MARKET_OVERVIEW_ENDPOINT) return response(JSON.stringify({ marketOverview: { indexLastValue: 3210000, indexChange: -12500, indexEqualWeightedLastValue: 950000, indexEqualWeightedChange: 3200, marketValue: 987654321, marketState: "Open" } }));\n      assert(url === TSETMC_DAILY_ALL_ENDPOINT, "must call the TSETMC all-instrument daily-close cross-check");
      return response(JSON.stringify({ closingPriceDailyAllInst: [
        { insCode: "123", dEven: 20261226, hEven: 105958, pClosing: 1190 },
        { insCode: "789", dEven: 20261226, hEven: 110203, pClosing: 491 },
      ] }));
    },
    now: fixedNow,
  });
  assert(ready.marketOverview.status === "reachable" && ready.marketOverview.indexLastValue === 3210000, "market-wide overview must be parsed independently of individual ticker rows");\n  assert(ready.marketOverview.freshness === "unknown", "market overview must not claim verified freshness without a source timestamp");\n  assert(ready.status === "ready", "well-formed named market rows should be ready when there are no ticker collisions");
  assert(ready.recordCount === 4 && ready.symbolCount === 3, "record and symbol counts must be reported separately");
  assert(ready.exactDuplicateRowsRemoved === 1 && ready.rows.length === 3, "only exact duplicate rows should be removed");
  assert(ready.timestampEvidence.candidateUnverified === 2, "MarketWatch and price-matched daily-all timestamps must remain unverified candidates");
  assert(ready.timestampEvidence.missing === 1, "unmatched zero-date clock-only rows must count as missing full timestamps");
  assert(ready.timestampEvidence.dailyAllMatched === 2 && ready.timestampEvidence.dailyAllFallbackApplied === 1, "daily-all fallback must require exact instrument and close-price match");
  assert(ready.timestampEvidence.dailyAllPriceMismatch === 1, "daily-all price conflicts must be rejected");
  assert(ready.rows.find((row) => row.instrumentCode === "123")?.sourceEventDate === "2026-12-26", "matching daily-all date should fill a missing MarketWatch date");
  assert(ready.qualityNotes.some((note) => note.includes("فقط ساعت") && note.includes("1")), "clock-only observations must be explicitly disclosed");
  assert(ready.timestampEvidence.verified === 0, "the pipeline must never claim verified freshness without independent proof");
  assert(ready.tradeSignalsAllowed === false, "raw public data must not enable trading signals");

  const ambiguous = await fetchMarketSnapshot({
    fetcher: async () => response(JSON.stringify([
      { lva: "نماد", insCode: "1", pdv: 10 },
      { lva: "نماد", insCode: "2", pdv: 11 },
    ])),
    now: fixedNow,
  });
  assert(ambiguous.status === "partial" && ambiguous.ambiguousSymbolGroups === 1, "same ticker with different instrument IDs must be preserved and flagged");

  const httpFailure = await fetchMarketSnapshot({
    fetcher: async () => response("blocked", 403),
    now: fixedNow,
  });
  assert(httpFailure.status === "unavailable" && httpFailure.httpStatus === 403, "HTTP failures must be explicit");

  const invalidJson = await fetchMarketSnapshot({
    fetcher: async () => response("{invalid"),
    now: fixedNow,
  });
  assert(invalidJson.status === "unavailable" && invalidJson.error?.includes("JSON") === true, "invalid JSON must not be treated as an empty successful snapshot");

  const empty = await fetchMarketSnapshot({
    fetcher: async () => response("{}"),
    now: fixedNow,
  });
  assert(empty.status === "unavailable" && empty.rows.length === 0, "unknown or empty payload envelopes must fail closed");

  const bodyReadFailure = await fetchMarketSnapshot({
    fetcher: async () => ({ ok: true, status: 200, text: async () => { throw new Error("body read failed"); } } as unknown as Response),
    now: fixedNow,
  });
  assert(bodyReadFailure.status === "unavailable" && bodyReadFailure.httpStatus === 200, "HTTP status must be retained when response-body reading fails");
  assert(bodyReadFailure.error?.includes("body read failed") === true, "body transport failures must retain their diagnostic message");

  const networkFailure = await fetchMarketSnapshot({
    fetcher: async () => { throw new TypeError("Network request failed"); },
    now: fixedNow,
  });
  assert(networkFailure.status === "unavailable" && networkFailure.httpStatus === null, "pre-response transport failures must remain distinguishable from HTTP failures");

  console.log("On-device market data pipeline tests passed");
}

void run();
