import { strict as assert } from "node:assert";
import { fetchInstrumentIntelligence } from "./instrument-intelligence";

const code = "35425587644337450";
const instrumentId = "IRO1MSMI0001";
const info = {
  instrumentInfo: {
    insCode: code, instrumentID: instrumentId, cIsin: "IRO1MSMI0000",
    lVal18AFC: "فملی", lVal30: "ملی صنایع مس ایران",
    sector: { lSecVal: "فلزات اساسی" }, eps: { estimatedEPS: "1045", sectorPE: 12.03 }, baseVol: 100000,
  },
};
const identity = { instrumentIdentity: { insCode: code, instrumentID: instrumentId, lVal18AFC: "فملی" } };
const quote = { closingPriceInfo: {
  insCode: code, instrumentID: instrumentId, lVal18AFC: "فملی",
  pDrCotVal: 100, pClosing: 99, priceFirst: 95, priceYesterday: 98,
  priceMin: 90, priceMax: 102, qTotTran5J: 1000, qTotCap: 99000, zTotTran: 20,
  dEven: 20261230, hEven: 100000,
} };
const fixtures: Record<string, unknown> = {
  "Instrument/GetInstrumentInfo/": info,
  "Instrument/GetInstrumentIdentity/": identity,
  "Codal/GetPreparedDataByInsCode/": { preparedData: [{ tracingNo: 123, title: "گزارش فعالیت ماهانه", sentDateTime: "1405/10/10", symbol: "فملی", url: "/Reports/Decision.aspx?LetterSerial=abc" }] },
  "Msg/GetMsgByInsCode/": { msg: [{ title: "پیام ناظر", text: "نماد متوقف شد", dEven: 20261230 }] },
  "ClosingPrice/GetClosingPriceInfo/": quote,
  "BestLimits/": { bestLimits: [{ pd: 99, qd: 100, zd: 1, po: 100, qo: 120, zo: 2 }] },
  "ClosingPrice/GetClosingPriceDailyList/": { closingPriceDaily: [{
    insCode: code, priceFirst: 95, priceMax: 102, priceMin: 90, pClosing: 99, qTotTran5J: 1000, dEven: 20261230, hEven: 100000,
  }] },
  "ClientType/GetClientType/": { clientType: { buy_I_Volume: 100, sell_I_Volume: 90, buy_N_Volume: 20, sell_N_Volume: 10 } },
};
const fetcher = async (url: string) => {
  const match = Object.entries(fixtures).find(([path]) => url.includes(path));
  if (!match) return new Response("not found", { status: 404 });
  return new Response(JSON.stringify(match[1]), { status: 200, headers: { "Content-Type": "application/json" } });
};

async function run() {
  const result = await fetchInstrumentIntelligence(code, "فملی", {
    fetcher,
    expectedInstrumentId: instrumentId,
    now: () => new Date("2026-12-30T06:30:00.000Z"),
  });
  assert.equal(result.status, "ready");
  assert.equal(result.identityStatus, "matched");
  assert.equal(result.identity.symbol, "فملی");
  assert.equal(result.identity.instrumentId, instrumentId);
  assert.equal(result.identity.eps, 1045);
  assert.equal(result.identity.sectorPe, 12.03);
  assert.equal(result.announcements.length, 1);
  assert.equal(result.announcements[0].tracingNo, 123);
  assert.equal(result.announcements[0].url, "https://www.codal.ir/Reports/Decision.aspx?LetterSerial=abc");
  assert.equal(result.messages.length, 1);
  assert.equal(result.quoteEvidence?.tradeSignalsAllowed, false);
  assert.equal(result.quoteEvidence?.quote.sourceTimestampStatus, "candidate_unverified");
  assert.equal(result.tradeSignalsAllowed, false);

  const mismatch = await fetchInstrumentIntelligence(code, "فملی", {
    fetcher,
    expectedInstrumentId: "IRO1OTHER0001",
  });
  assert.equal(mismatch.status, "blocked");
  assert.equal(mismatch.identityStatus, "mismatch");

  let invalidRejected = false;
  try { await fetchInstrumentIntelligence("35x", "فملی", { fetcher }); } catch { invalidRejected = true; }
  assert.equal(invalidRejected, true);
  console.log("instrument intelligence tests passed");
}
void run();
