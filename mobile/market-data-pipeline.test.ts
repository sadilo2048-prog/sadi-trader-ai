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
    fetcher: async (url) => {
      assert(url === TSETMC_MARKETWATCH_ENDPOINT, "must call the direct public TSETMC endpoint");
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

  console.log("On-device market data pipeline tests passed");
}

void run();
