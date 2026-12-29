import { fetchMarketSnapshot, TSETMC_MARKETWATCH_ENDPOINT, TSETMC_DAILY_ALL_ENDPOINT } from "./market-data-pipeline";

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
      assert(headers["User-Agent"]?.startsWith("SADI-TRADER-AI/"), "request must identify the app consistently with the other TSETMC client");
      assert(headers.Referer === "https://www.tsetmc.com/", "request must include the official TSETMC referer");
      if (url === TSETMC_DAILY_ALL_ENDPOINT) {
        return response(JSON.stringify({ closingPriceDailyAllInst: [
          { insCode: "123", pClosing: 1190, dEven: 20261226, hEven: 110000 },
          { insCode: "456", pClosing: 2190, dEven: 20261226, hEven: 110000 },
        ] }));
      }
      assert(url === TSETMC_MARKETWATCH_ENDPOINT, "must call the direct public TSETMC MarketWatch endpoint");
      return response(JSON.stringify(payload));
    },
    now: fixedNow,
  });
  assert(ready.status === "ready", "well-formed named market rows should be ready when there are no ticker collisions");
  assert(ready.recordCount === 4 && ready.symbolCount === 3, "record and symbol counts must be reported separately");
  assert(ready.exactDuplicateRowsRemoved === 1 && ready.rows.length === 3, "only exact duplicate rows should be removed");
  assert(ready.timestampEvidence.candidateUnverified === 2, "both original and safely cross-checked source event times remain unverified candidates");
  const clockOnly = ready.rows.find((row) => row.symbol === "نماد-فقط-ساعت");
  assert(clockOnly?.sourceTimestampCandidate === null && clockOnly.sourceTimestampStatus === "not_provided" && clockOnly.sourceEventTime === "11:02:03", "zero source date with a valid clock must be preserved as time-only, never as a complete timestamp");
  assert(ready.timestampEvidence.missing === 1, "time-only rows must count as missing full timestamps");
  assert(ready.timestampEvidence.verified === 0, "the pipeline must never claim verified freshness without independent proof");
  assert(ready.tradeSignalsAllowed === false, "raw public data must not enable trading signals");
  assert(ready.timestampEvidence.dailyAllMatched === 2, "daily-all endpoint must match instruments by unique code");
  assert(ready.timestampEvidence.dailyAllFallbackApplied === 1, "date fallback must require exact positive closing-price match and only fill missing source dates");
  assert(ready.timestampEvidence.verified === 0, "same-provider cross-check must not claim independent verification");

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
