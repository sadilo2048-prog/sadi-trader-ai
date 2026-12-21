export type SnapshotRecency = "recent" | "older" | "future" | "unknown";

function numericValue(input: unknown): number | null {
  const value =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>).value
      : input;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const normalized = value
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[٬,\s]/g, "")
    .replace(/٫/g, ".");
  if (!normalized || normalized === "-" || normalized === "—") return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function firstPositive(row: Record<string, unknown>, primary: string, fallback?: string): number | null {
  const first = numericValue(row[primary]);
  if (first !== null && first > 0) return first;
  const second = fallback ? numericValue(row[fallback]) : null;
  return second !== null && second > 0 ? second : null;
}

function activityValue(row: Record<string, unknown>, primary: string, fallback: string): number | null {
  const first = numericValue(row[primary]);
  return first !== null ? first : numericValue(row[fallback]);
}

function uniqueRows(rows: unknown[], symbolField: string) {
  const grouped = new Map<string, Record<string, unknown>[]>();
  rows.forEach((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const row = value as Record<string, unknown>;
    const symbol = normalizeTickerSymbol(row[symbolField]);
    if (!symbol) return;
    const group = grouped.get(symbol) ?? [];
    group.push(row);
    grouped.set(symbol, group);
  });
  const unique = new Map<string, Record<string, unknown>>();
  let duplicates = 0;
  grouped.forEach((group, symbol) => {
    if (group.length === 1) unique.set(symbol, group[0]);
    else duplicates += group.length;
  });
  return { unique, duplicates, namedCount: grouped.size };
}

export function normalizeTickerSymbol(input: unknown): string {
  return String(input ?? "")
    .normalize("NFKC")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ۀة]/g, "ه")
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[\s\u200c\u200d._-]+/g, "")
    .toLowerCase();
}

export function classifyMarketWatchInstrument(description: unknown, isin?: unknown): string {
  const normalizedIsin = String(isin ?? "").trim().toUpperCase();
  if (/^IRO[15]/.test(normalizedIsin)) return "سهام عادی";
  if (/^IRT1/.test(normalizedIsin)) return "صندوق / ETF";
  if (/^(IRO9|IRS4|IROF)/.test(normalizedIsin)) return "اختیار معامله";
  if (/^IRB3TR/.test(normalizedIsin)) return "اوراق بدهی";
  const value = String(description ?? "").toLowerCase();
  if (/اختیار|اختيار|option|\bcall\b|\bput\b/.test(value)) return "اختیار معامله";
  if (/صندوق|etf|درآمد ثابت|مختلط|طلا/.test(value)) return "صندوق / ETF";
  if (/اوراق|اخزا|اراد|مرابحه|صکوک|اسناد خزانه/.test(value)) return "اوراق بدهی";
  return "سایر / نامشخص";
}

export function compareTseMarketWatch(tseRows: unknown[], marketRows: unknown[]): string[] {
  const tse = uniqueRows(tseRows, "instrumentName");
  const market = uniqueRows(marketRows, "lva");
  const matched = [...tse.unique.keys()].filter((symbol) => market.unique.has(symbol));
  const notes = [
    `مقایسه مستقل دو منبع: ${matched.length} نماد یکتا با تطبیق دقیق نام نرمال‌شده؛ موارد تکراری/مبهم TSE=${tse.duplicates} و MarketWatch=${market.duplicates} از مقایسه کنار گذاشته شد.`,
  ];
  if (!matched.length) {
    notes.push("هیچ نماد یکتای مشترکی برای مقایسه فیلدها پیدا نشد؛ نتیجه اعتبارسنجی بین‌منبعی نامشخص است.");
    return notes;
  }

  const fields = [
    { key: "last", label: "آخرین قیمت", tse: (row: Record<string, unknown>) => firstPositive(row, "lastPrice"), market: (row: Record<string, unknown>) => firstPositive(row, "pdv", "pDrCotVal"), price: true },
    { key: "close", label: "قیمت پایانی", tse: (row: Record<string, unknown>) => firstPositive(row, "closingPrice"), market: (row: Record<string, unknown>) => firstPositive(row, "pcl", "pClosing"), price: true },
    { key: "volume", label: "حجم", tse: (row: Record<string, unknown>) => numericValue(row.tradeVolume), market: (row: Record<string, unknown>) => activityValue(row, "qtj", "qTotTran5J"), price: false },
    { key: "turnover", label: "ارزش", tse: (row: Record<string, unknown>) => numericValue(row.tradeValue), market: (row: Record<string, unknown>) => activityValue(row, "qtc", "qTotCap"), price: false },
    { key: "count", label: "تعداد معاملات", tse: (row: Record<string, unknown>) => numericValue(row.tradeCount), market: (row: Record<string, unknown>) => activityValue(row, "ztt", "zTotTran"), price: false },
  ];

  fields.forEach((field) => {
    let compared = 0;
    let equal = 0;
    let different = 0;
    let missing = 0;
    const examples: string[] = [];
    matched.forEach((symbol) => {
      const left = field.tse(tse.unique.get(symbol)!);
      const right = field.market(market.unique.get(symbol)!);
      const validLeft = left !== null && (!field.price || left > 0);
      const validRight = right !== null && (!field.price || right > 0);
      if (!validLeft || !validRight) {
        missing += 1;
        return;
      }
      compared += 1;
      if (left === right) {
        equal += 1;
      } else {
        different += 1;
        if (examples.length < 3) examples.push(`${symbol}: TSE=${left} / MarketWatch=${right}`);
      }
    });
    notes.push(`${field.label}: قابل‌مقایسه=${compared}، برابر دقیق=${equal}، متفاوت=${different}، ناموجود/نامعتبر=${missing}.`);
    if (examples.length) notes.push(`نمونه اختلاف ${field.label}: ${examples.join("؛ ")}.`);
  });
  notes.push("اختلاف عددی به‌تنهایی تعارض قطعی نیست؛ دو منبع timestamp مشترک و تأییدشده ندارند و ممکن است زمان به‌روزرسانی یا تعریف فیلد متفاوت باشد.");
  return notes;
}

export type InstrumentIdentityCandidate = {
  symbol: string;
  normalizedSymbol: string;
  tseIsin: string;
  marketInsCode: string;
  marketInstrumentId: string | null;
};

function identifierText(input: unknown): string {
  if (input === null || input === undefined) return "";
  if (typeof input === "object" && !Array.isArray(input)) {
    const item = input as Record<string, unknown>;
    return identifierText(item.value ?? item.code ?? item.id);
  }
  return String(input).trim();
}

export function buildIdentityCandidates(
  tseRows: unknown[],
  marketRows: unknown[],
  maxSamples = 5,
): { candidates: InstrumentIdentityCandidate[]; notes: string[] } {
  const tseGroups = new Map<string, Array<{ symbol: string; isin: string }>>();
  tseRows.forEach((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const row = value as Record<string, unknown>;
    const symbol = String(row.instrumentName ?? row.companyNamePersian ?? "").trim();
    const normalizedSymbol = normalizeTickerSymbol(symbol);
    if (!normalizedSymbol) return;
    const group = tseGroups.get(normalizedSymbol) ?? [];
    group.push({ symbol, isin: identifierText(row.instrumentId ?? row.cIsin ?? row.isin) });
    tseGroups.set(normalizedSymbol, group);
  });

  const marketGroups = new Map<string, Array<{ symbol: string; insCode: string; instrumentId: string }>>();
  marketRows.forEach((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const row = value as Record<string, unknown>;
    const symbol = String(row.lva ?? row.lVal18AFC ?? row.symbol ?? "").trim();
    const normalizedSymbol = normalizeTickerSymbol(symbol);
    if (!normalizedSymbol) return;
    const group = marketGroups.get(normalizedSymbol) ?? [];
    group.push({
      symbol,
      insCode: identifierText(row.insCode ?? row.inscode),
      instrumentId: identifierText(row.insID ?? row.instrumentID ?? row.instrumentId),
    });
    marketGroups.set(normalizedSymbol, group);
  });

  const common = [...tseGroups.keys()].filter((symbol) => marketGroups.has(symbol));
  const candidates: InstrumentIdentityCandidate[] = [];
  let ambiguous = 0;
  let missingTseIsin = 0;
  let missingMarketInsCode = 0;
  common.forEach((normalizedSymbol) => {
    const left = tseGroups.get(normalizedSymbol) ?? [];
    const right = marketGroups.get(normalizedSymbol) ?? [];
    if (left.length !== 1 || right.length !== 1) {
      ambiguous += 1;
      return;
    }
    if (!left[0].isin) {
      missingTseIsin += 1;
      return;
    }
    if (!right[0].insCode) {
      missingMarketInsCode += 1;
      return;
    }
    candidates.push({
      symbol: left[0].symbol,
      normalizedSymbol,
      tseIsin: left[0].isin.toUpperCase(),
      marketInsCode: right[0].insCode,
      marketInstrumentId: right[0].instrumentId || null,
    });
  });

  return {
    candidates: candidates.slice(0, Math.max(0, maxSamples)),
    notes: [
      `تطبیق هویتی: ${common.length} نماد مشترک بر اساس نام نرمال‌شده؛ ${candidates.length} مورد دارای هر دو شناسه ISIN و InsCode هستند.`,
      `موارد مبهم/تکراری: ${ambiguous}؛ ISIN ناموجود در TSE: ${missingTseIsin}؛ InsCode ناموجود در MarketWatch: ${missingMarketInsCode}.`,
      `شناسه ابزار ISIN در MarketWatch برای ${candidates.filter((candidate) => candidate.marketInstrumentId).length} مورد از ${candidates.length} نامزد نمونه‌پذیر موجود است؛ نبود آن به‌عنوان نقص هویت گزارش می‌شود.`,
      "ISIN ابزار TSE با instrumentID در پاسخ هویت و insID در MarketWatch مقایسه می‌شود؛ cIsin شناسه شرکت است و جایگزین instrumentID ابزار نیست.",
      candidates.length
        ? `بررسی زنده هویت برای حداکثر ${Math.min(candidates.length, Math.max(0, maxSamples))} نمونه انجام می‌شود.`
        : "نمونه‌ای با هر دو شناسه پیدا نشد؛ تطبیق هویت بین دو منبع فعلاً قابل انجام نیست.",
    ],
  };
}

export function verifyInstrumentIdentity(
  candidate: InstrumentIdentityCandidate,
  payload: unknown,
): {
  status:
    | "matched"
    | "matched_without_inscode_echo"
    | "symbol_mismatch"
    | "marketwatch_id_mismatch"
    | "inscode_mismatch"
    | "instrument_id_mismatch"
    | "missing_symbol"
    | "missing_marketwatch_id"
    | "missing_instrument_id"
    | "invalid";
  actualSymbol: string | null;
  actualInstrumentId: string | null;
  actualCompanyIsin: string | null;
  actualInsCode: string | null;
} {
  const empty = {
    actualSymbol: null,
    actualInstrumentId: null,
    actualCompanyIsin: null,
    actualInsCode: null,
  };
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { status: "invalid", ...empty };
  }
  const root = payload as Record<string, unknown>;
  const nested = root.instrumentIdentity ?? root.instrument ?? root;
  if (!nested || typeof nested !== "object" || Array.isArray(nested)) {
    return { status: "invalid", ...empty };
  }
  const item = nested as Record<string, unknown>;
  // TSETMC documents lVal18AFC as the Persian ticker; lVal18 is a Latin name.
  const actualSymbol = identifierText(
    item.lVal18AFC ?? item.instrumentName ?? item.symbol ?? item.lVal18,
  ) || null;
  const actualInstrumentId = identifierText(
    item.instrumentID ?? item.instrumentId ?? item.insID,
  ).toUpperCase() || null;
  const actualCompanyIsin = identifierText(item.cIsin).toUpperCase() || null;
  const actualInsCode = identifierText(item.insCode) || null;
  const observed = { actualSymbol, actualInstrumentId, actualCompanyIsin, actualInsCode };

  if (!actualSymbol) return { status: "missing_symbol", ...observed };
  if (normalizeTickerSymbol(actualSymbol) !== candidate.normalizedSymbol) {
    return { status: "symbol_mismatch", ...observed };
  }
  // Some identity responses return insCode=0 as an omitted/unavailable echo.
  // Do not treat that sentinel as a mismatch; positive, conflicting IDs remain a hard failure.
  if (actualInsCode && actualInsCode !== "0" && actualInsCode !== candidate.marketInsCode) {
    return { status: "inscode_mismatch", ...observed };
  }
  if (!candidate.marketInstrumentId) {
    return { status: "missing_marketwatch_id", ...observed };
  }
  if (candidate.marketInstrumentId.toUpperCase() !== candidate.tseIsin.toUpperCase()) {
    return { status: "marketwatch_id_mismatch", ...observed };
  }
  if (!actualInstrumentId) return { status: "missing_instrument_id", ...observed };
  if (actualInstrumentId !== candidate.tseIsin.toUpperCase()) {
    return { status: "instrument_id_mismatch", ...observed };
  }
  if (!actualInsCode || actualInsCode === "0") {
    return { status: "matched_without_inscode_echo", ...observed };
  }
  return { status: "matched", ...observed };
}

function parseTehranTimestamp(dateInput: string | null, timeInput: string | null): number | null {
  if (!dateInput || !timeInput) return null;
  const date = dateInput.replace(/\D/g, "");
  const time = timeInput.replace(/\D/g, "").padStart(6, "0");
  if (!/^\d{8}$/.test(date) || !/^\d{6}$/.test(time)) return null;
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(4, 6));
  const day = Number(date.slice(6, 8));
  const hour = Number(time.slice(0, 2));
  const minute = Number(time.slice(2, 4));
  const second = Number(time.slice(4, 6));
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return null;
  const utc = Date.UTC(year, month - 1, day, hour, minute, second);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  // TSETMC hEven is Tehran local time (UTC+03:30); retain that timezone explicitly.
  return utc - 210 * 60 * 1000;
}

export function assessSnapshotRecency(
  sourceDate: string | null,
  sourceTime: string | null,
  nowMs: number,
  maxAgeSeconds = 15 * 60,
): { status: SnapshotRecency; ageSeconds: number | null } {
  const sourceMs = parseTehranTimestamp(sourceDate, sourceTime);
  if (sourceMs === null || !Number.isFinite(nowMs)) return { status: "unknown", ageSeconds: null };
  const ageSeconds = Math.floor((nowMs - sourceMs) / 1000);
  if (ageSeconds < -120) return { status: "future", ageSeconds };
  if (ageSeconds < 0) return { status: "recent", ageSeconds };
  return {
    status: ageSeconds <= maxAgeSeconds ? "recent" : "older",
    ageSeconds,
  };
}


export type SamplingTimestampSourceEvidence = {
  symbol_observations: number;
  candidate_unverified: number;
  missing: number;
  invalid: number;
  distinct_candidate_values: number;
  symbols_with_advancing_candidate: number;
  per_round: Array<{ round: number; observed: number; candidate_unverified: number; missing: number; invalid: number }>;
};

export function summarizeSamplingTimestampEvidence(snapshots: unknown[]): {
  rounds: number;
  sources: { TSE: SamplingTimestampSourceEvidence; TSETMC: SamplingTimestampSourceEvidence };
} {
  const createSource = (): SamplingTimestampSourceEvidence => ({
    symbol_observations: 0,
    candidate_unverified: 0,
    missing: 0,
    invalid: 0,
    distinct_candidate_values: 0,
    symbols_with_advancing_candidate: 0,
    per_round: [],
  });
  const sources = { TSE: createSource(), TSETMC: createSource() };
  const valuesBySourceAndSymbol: Record<"TSE" | "TSETMC", Map<string, Set<string>>> = {
    TSE: new Map(),
    TSETMC: new Map(),
  };

  snapshots.forEach((snapshotValue, index) => {
    const snapshot = snapshotValue && typeof snapshotValue === "object" && !Array.isArray(snapshotValue)
      ? snapshotValue as Record<string, unknown>
      : {};
    const symbols = Array.isArray(snapshot.symbols) ? snapshot.symbols : [];
    (["TSE", "TSETMC"] as const).forEach((source) => {
      const summary = { round: Number(snapshot.round) || index + 1, observed: 0, candidate_unverified: 0, missing: 0, invalid: 0 };
      symbols.forEach((symbolValue) => {
        if (!symbolValue || typeof symbolValue !== "object" || Array.isArray(symbolValue)) return;
        const symbol = symbolValue as Record<string, unknown>;
        const normalizedSymbol = String(symbol.normalized_symbol ?? "");
        const sourceData = symbol[source.toLowerCase()] as Record<string, unknown> | null;
        if (!sourceData) return;
        summary.observed += 1;
        const timestamp = sourceData.source_timestamp as Record<string, unknown> | undefined;
        const status = String(timestamp?.status ?? "not_provided");
        const value = typeof timestamp?.value === "string" ? timestamp.value : "";
        const evidence = sources[source];
        evidence.symbol_observations += 1;
        if (status === "candidate_unverified" && value) {
          summary.candidate_unverified += 1;
          evidence.candidate_unverified += 1;
          if (normalizedSymbol) {
            const symbolValues = valuesBySourceAndSymbol[source].get(normalizedSymbol) ?? new Set<string>();
            symbolValues.add(value);
            valuesBySourceAndSymbol[source].set(normalizedSymbol, symbolValues);
          }
        } else if (status === "invalid_or_missing" || (status === "candidate_unverified" && !value)) {
          summary.invalid += 1;
          evidence.invalid += 1;
        } else {
          summary.missing += 1;
          evidence.missing += 1;
        }
      });
      sources[source].per_round.push(summary);
    });
  });

  (["TSE", "TSETMC"] as const).forEach((source) => {
    const evidence = sources[source];
    evidence.distinct_candidate_values = new Set(
      [...valuesBySourceAndSymbol[source].values()].flatMap((values) => [...values]),
    ).size;
    evidence.symbols_with_advancing_candidate = [...valuesBySourceAndSymbol[source].values()]
      .filter((values) => values.size > 1).length;
  });

  return { rounds: snapshots.length, sources };
}
