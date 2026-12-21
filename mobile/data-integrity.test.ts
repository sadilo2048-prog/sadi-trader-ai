import {
  assessSnapshotRecency,
  buildIdentityCandidates,
  classifyMarketWatchInstrument,
  compareTseMarketWatch,
  verifyInstrumentIdentity,
  summarizeSamplingTimestampEvidence,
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
assert(classifyMarketWatchInstrument("شرکت نمونه", "IRO10000000001") === "سهام عادی", "share ISIN prefix should override description");
assert(classifyMarketWatchInstrument("شرکت نمونه", "IRT10000000001") === "صندوق / ETF", "fund ISIN prefix should classify as ETF");
assert(classifyMarketWatchInstrument("شرکت نمونه", "IRO90000000001") === "اختیار معامله", "option ISIN prefix should classify options");
assert(classifyMarketWatchInstrument("شرکت نمونه", "IRB3TR0000001") === "اوراق بدهی", "debt ISIN prefix should classify debt");

const identityCandidates = buildIdentityCandidates(
  [{ instrumentName: "فملی", instrumentId: "IRO1TEST0001" }],
  [{ lva: "فملی", insCode: "123456789", insID: "IRO1TEST0001" }],
  5,
);
assert(identityCandidates.candidates.length === 1, "ISIN and InsCode should produce a crosswalk candidate");
const verifiedIdentity = verifyInstrumentIdentity(identityCandidates.candidates[0], {
  instrumentIdentity: {
    insCode: "123456789",
    instrumentID: "IRO1TEST0001",
    cIsin: "IRO1COMPANY0001",
    lVal18: "FAMELI CO",
    lVal18AFC: "فملی",
  },
});
assert(verifiedIdentity.status === "matched", "Persian ticker, InsCode and instrument ISIN should match");
assert(verifiedIdentity.actualCompanyIsin === "IRO1COMPANY0001", "company ISIN should be retained separately");
const zeroInsCodeEcho = verifyInstrumentIdentity(identityCandidates.candidates[0], {
  instrumentIdentity: {
    insCode: 0,
    instrumentID: "IRO1TEST0001",
    cIsin: "IRO1COMPANY0001",
    lVal18AFC: "فملی",
  },
});
assert(
  zeroInsCodeEcho.status === "matched_without_inscode_echo",
  "zero InsCode echo should not override matching Persian ticker and instrument ISIN",
);
assert(
  zeroInsCodeEcho.actualInsCode === "0",
  "raw zero InsCode echo should remain visible for diagnostics",
);
const wrongTickerField = verifyInstrumentIdentity(identityCandidates.candidates[0], {
  instrumentIdentity: {
    insCode: "123456789",
    instrumentID: "IRO1TEST0001",
    cIsin: "IRO1COMPANY0001",
    lVal18: "FAMELI CO",
  },
});
assert(wrongTickerField.status === "symbol_mismatch", "Latin lVal18 must not be mistaken for the Persian ticker");
const wrongInstrumentId = verifyInstrumentIdentity(identityCandidates.candidates[0], {
  instrumentIdentity: {
    insCode: "123456789",
    instrumentID: "IRO1OTHER0001",
    cIsin: "IRO1COMPANY0001",
    lVal18AFC: "فملی",
  },
});
assert(wrongInstrumentId.status === "instrument_id_mismatch", "wrong instrumentID must not be accepted");
const wrongInsCode = verifyInstrumentIdentity(identityCandidates.candidates[0], {
  instrumentIdentity: {
    insCode: "987654321",
    instrumentID: "IRO1TEST0001",
    lVal18AFC: "فملی",
  },
});
assert(wrongInsCode.status === "inscode_mismatch", "a different returned InsCode must be rejected");

const sourceMs = Date.UTC(2026, 11, 20, 19, 10, 0) - 210 * 60 * 1000;
assert(assessSnapshotRecency("2026/12/20", "19:10:00", sourceMs + 60_000).status === "recent", "one-minute-old Tehran snapshot should be recent");
assert(assessSnapshotRecency("2026/12/20", "19:10:00", sourceMs + 16 * 60_000).status === "older", "older-than-threshold snapshot should be older");
assert(assessSnapshotRecency("2026/12/20", "19:10:00", sourceMs - 5 * 60_000).status === "future", "future snapshot should be flagged");
assert(assessSnapshotRecency("0", "19:10:00", sourceMs).status === "unknown", "invalid source date must remain unknown");
console.log("Data integrity tests passed");


const timestampEvidence = summarizeSamplingTimestampEvidence([
  {
    round: 1,
    symbols: [
      { normalized_symbol: "femeli", tse: { source_timestamp: { value: null, status: "not_provided" } }, tsetmc: { source_timestamp: { value: "20261221T090000+03:30", status: "candidate_unverified" } } },
      { normalized_symbol: "khodro", tse: { source_timestamp: { value: null, status: "not_provided" } }, tsetmc: { source_timestamp: { value: null, status: "invalid_or_missing" } } },
    ],
  },
  {
    round: 2,
    symbols: [
      { normalized_symbol: "femeli", tse: { source_timestamp: { value: null, status: "not_provided" } }, tsetmc: { source_timestamp: { value: "20261221T090100+03:30", status: "candidate_unverified" } } },
      { normalized_symbol: "khodro", tse: { source_timestamp: { value: null, status: "not_provided" } }, tsetmc: { source_timestamp: { value: null, status: "invalid_or_missing" } } },
    ],
  },
]);
assert(timestampEvidence.rounds === 2, "all sampling rounds should be counted");
assert(timestampEvidence.sources.TSE.symbol_observations === 4, "TSE observations should include all symbols and rounds");
assert(timestampEvidence.sources.TSE.missing === 4, "missing TSE timestamps should remain explicitly missing");
assert(timestampEvidence.sources.TSETMC.candidate_unverified === 2, "unverified source timestamps should be counted separately");
assert(timestampEvidence.sources.TSETMC.invalid === 2, "invalid TSETMC timestamps should be counted separately");
assert(timestampEvidence.sources.TSETMC.symbols_with_advancing_candidate === 1, "timestamp progression should be counted per symbol without calling it verified freshness");
