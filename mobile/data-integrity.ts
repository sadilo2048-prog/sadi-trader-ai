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

export function classifyMarketWatchInstrument(description: unknown): string {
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
