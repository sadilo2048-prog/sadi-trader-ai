import { fetchMarketSnapshot, TSETMC_MARKETWATCH_ENDPOINT } from "./market-data-pipeline";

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
    ],
  };
  const ready = await fetchMarketSnapshot({
    fetcher: async (url, init) => {
      assert(url === TSETMC_MARKETWATCH_ENDPOINT, "must call the direct public TSETMC endpoint");
      const headers = (init?.headers ?? {}) as Record<string, string>;
      assert(headers["User-Agent"] === "SADI-TRADER-AI/0.7.3", "request must identify the app consistently with the other TSETMC client");
      assert(headers.Referer === "https://www.tsetmc.com/", "request must include the official TSETMC referer");
      return response(JSON.stringify(payload));
    },
    now: fixedNow,
  });
  assert(ready.status === "ready", "well-formed named market rows should be ready when there are no ticker collisions");
  assert(ready.recordCount === 3 && ready.symbolCount === 2, "record and symbol counts must be reported separately");
  assert(ready.exactDuplicateRowsRemoved === 1 && ready.rows.length === 2, "only exact duplicate rows should be removed");
  assert(ready.timestampEvidence.candidateUnverified === 1, "source event time must remain an unverified candidate");
  assert(ready.timestampEvidence.verified === 0, "the pipeline must never claim verified freshness without independent proof");
  assert(ready.tradeSignalsAllowed === false, "raw public data must not enable trading signals");
  assert(ready.deliveryStatus === "live" && ready.cacheAgeSeconds === 0, "successful response must be labelled live without claiming verified freshness");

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


  let retryCalls = 0;
  const recovered = await fetchMarketSnapshot({
    fetcher: async () => { retryCalls += 1; return retryCalls === 1 ? response("temporary gateway error", 502) : response(JSON.stringify(payload)); },
    now: fixedNow,
  });
  assert(retryCalls === 2 && recovered.deliveryStatus === "live" && recovered.httpStatus === 200, "a transient 502 should be retried once and recover on a successful response");

  let cachedValue: string | null = null;
  const cacheStore = {
    getItem: async () => cachedValue,
    setItem: async (_key: string, value: string) => { cachedValue = value; },
  };
  const initialLive = await fetchMarketSnapshot({ fetcher: async () => response(JSON.stringify(payload)), now: fixedNow, cacheStore });
  assert(initialLive.deliveryStatus === "live" && cachedValue !== null, "successful snapshots should be saved locally");
  let failedCalls = 0;
  const restored = await fetchMarketSnapshot({
    fetcher: async () => { failedCalls += 1; return response("gateway unavailable", 502); },
    now: fixedNow,
    cacheStore,
  });
  assert(failedCalls === 3, "transient 502 should use at most two bounded retries");
  assert(restored.deliveryStatus === "cached" && restored.status === "partial", "last successful data must be explicitly labelled cached after repeated 502");
  assert(restored.rows.length === initialLive.rows.length && restored.tradeSignalsAllowed === false, "cached data may be displayed but must never enable trading signals");
  assert(restored.error?.includes("502") === true, "cached fallback must preserve the live source failure");

  const rateLimited = await fetchMarketSnapshot({
    fetcher: async () => response("rate limited", 429),
    now: fixedNow,
  });
  assert(rateLimited.httpStatus === 429, "rate limiting must remain visible and must not be hidden by retry behavior");

  console.log("On-device market data pipeline tests passed");
}

void run();
