import { TsetmcClient, type TsetmcEvidence } from "./tsetmc-client";

export type InstrumentIdentityStatus = "matched" | "not_echoed" | "mismatch";
export type InstrumentNotice = {
  tracingNo: number | null;
  title: string;
  sentAt: string | null;
  symbol: string | null;
  url: string | null;
};
export type InstrumentMessage = {
  title: string;
  text: string;
  date: string | null;
};
export type InstrumentIntelligence = {
  status: "ready" | "partial" | "blocked" | "unavailable";
  insCode: string;
  requestedSymbol: string;
  receivedAt: string;
  identityStatus: InstrumentIdentityStatus;
  identity: {
    symbol: string | null;
    companyName: string | null;
    instrumentId: string | null;
    companyIsin: string | null;
    sector: string | null;
    subSector: string | null;
    market: string | null;
    board: string | null;
    eps: number | null;
    pe: number | null;
    sectorPe: number | null;
    baseVolume: number | null;
  };
  identityChecks: {
    infoInsCode: string | null;
    identityInsCode: string | null;
    expectedInstrumentId: string | null;
    infoInstrumentId: string | null;
    quoteInstrumentId: string | null;
  };
  quoteEvidence: TsetmcEvidence | null;
  announcements: InstrumentNotice[];
  messages: InstrumentMessage[];
  sourceStatus: {
    instrumentInfo: "ok" | "unavailable" | "schema_unrecognized";
    instrumentIdentity: "ok" | "unavailable" | "schema_unrecognized";
    codalByInsCode: "ok" | "unavailable" | "schema_unrecognized";
    supervisorMessages: "ok" | "unavailable" | "schema_unrecognized";
  };
  tradeSignalsAllowed: false;
  notes: string[];
};

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
type Options = {
  fetcher?: FetchLike;
  quoteClient?: TsetmcClient;
  now?: () => Date;
  expectedInstrumentId?: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function text(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const result = String(value).trim();
  return result || null;
}
function numeric(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(String(value).replace(/,/g, "").trim());
  return Number.isFinite(parsed) ? parsed : null;
}
function nestedRecord(payload: unknown, keys: string[]): Record<string, unknown> | null {
  if (!isRecord(payload)) return null;
  for (const key of keys) if (isRecord(payload[key])) return payload[key] as Record<string, unknown>;
  return null;
}
function nestedRows(payload: unknown, keys: string[]): Record<string, unknown>[] | null {
  if (Array.isArray(payload)) return payload.filter(isRecord);
  if (!isRecord(payload)) return null;
  for (const key of keys) {
    if (Array.isArray(payload[key])) return (payload[key] as unknown[]).filter(isRecord);
  }
  return null;
}
function getInsCode(row: Record<string, unknown> | null): string | null {
  const code = row ? text(row.insCode ?? row.inscode ?? row.InsCode ?? row.instrumentCode) : null;
  return code === "0" ? null : code;
}
function safeCodalUrl(value: unknown): string | null {
  const url = text(value);
  if (!url) return null;
  try {
    const parsed = new URL(url, "https://www.codal.ir");
    return parsed.hostname === "www.codal.ir" || parsed.hostname === "codal.ir" ? parsed.toString() : null;
  } catch {
    return null;
  }
}
function normalizeNotices(rows: Record<string, unknown>[]): InstrumentNotice[] {
  return rows.slice(0, 30).map((row) => ({
    tracingNo: numeric(row.tracingNo ?? row.TracingNo),
    title: text(row.title ?? row.Title ?? row.title_Fa ?? row.letterTitle) ?? "اطلاعیه بدون عنوان",
    sentAt: text(row.sentDateTime ?? row.SentDateTime ?? row.publishDateTime ?? row.PublishDateTime ?? row.date),
    symbol: text(row.symbol ?? row.Symbol ?? row.lVal18AFC),
    url: safeCodalUrl(row.url ?? row.Url ?? row.link),
  }));
}
function normalizeMessages(rows: Record<string, unknown>[]): InstrumentMessage[] {
  return rows.slice(0, 30).map((row) => ({
    title: text(row.title ?? row.Title ?? row.subject ?? row.Subject) ?? "پیام ناظر",
    text: text(row.text ?? row.Text ?? row.message ?? row.Message ?? row.msg) ?? "",
    date: text(row.date ?? row.Date ?? row.dEven ?? row.hEven),
  })).filter((row) => row.title || row.text);
}
function validateInsCode(value: string): string {
  const code = value.trim();
  if (!/^\d{1,20}$/.test(code)) throw new Error("کد ابزار TSETMC باید فقط شامل عدد باشد.");
  return code;
}

export async function fetchInstrumentIntelligence(
  insCodeInput: string,
  requestedSymbol: string,
  options: Options = {},
): Promise<InstrumentIntelligence> {
  const insCode = validateInsCode(insCodeInput);
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? (() => new Date());
  const headers = {
    Accept: "application/json, text/plain, */*",
    "Cache-Control": "no-cache",
    "User-Agent": "SADI-TRADER-AI/0.8.2",
    Referer: "https://www.tsetmc.com/",
  };
  const get = async (path: string): Promise<unknown> => {
    const response = await fetcher(`https://cdn.tsetmc.com/api/${path}`, { method: "GET", headers });
    if (!response.ok) throw new Error(`TSETMC HTTP ${response.status}`);
    return response.json();
  };
  const settled = await Promise.allSettled([
    get(`Instrument/GetInstrumentInfo/${insCode}`),
    get(`Instrument/GetInstrumentIdentity/${insCode}`),
    get(`Codal/GetPreparedDataByInsCode/30/${insCode}`),
    get(`Msg/GetMsgByInsCode/${insCode}`),
    (options.quoteClient ?? new TsetmcClient({ fetcher, minIntervalMs: 0 })).fetchEvidence(insCode, 90),
  ]);
  const receivedAt = now().toISOString();
  const value = (index: number) => settled[index].status === "fulfilled" ? settled[index].value : null;
  const infoPayload = value(0);
  const identityPayload = value(1);
  const codalPayload = value(2);
  const messagesPayload = value(3);
  const info = nestedRecord(infoPayload, ["instrumentInfo"]) ?? (isRecord(infoPayload) ? infoPayload : null);
  const identity = nestedRecord(identityPayload, ["instrumentIdentity"]) ?? (isRecord(identityPayload) ? identityPayload : null);
  const codalRows = nestedRows(codalPayload, ["preparedData", "preparedDataByInsCode", "data", "items"]);
  const messageRows = nestedRows(messagesPayload, ["msg", "messages", "message", "data", "items"]);
  const quoteEvidence = settled[4].status === "fulfilled" ? settled[4].value : null;
  const infoInsCode = getInsCode(info);
  const identityInsCode = getInsCode(identity);
  const infoInstrumentId = text(info?.instrumentID ?? info?.insID ?? info?.instrumentId);
  const identityInstrumentId = text(identity?.instrumentID ?? identity?.insID ?? identity?.instrumentId);
  const quoteInstrumentId = quoteEvidence?.quote.instrumentId ?? null;
  const instrumentId = infoInstrumentId ?? identityInstrumentId ?? quoteInstrumentId;
  const expectedInstrumentId = text(options.expectedInstrumentId);
  const echoedCodes = [infoInsCode, identityInsCode].filter((item): item is string => Boolean(item));
  const quoteReturnedCode = quoteEvidence?.quote.returnedInsCode;
  const quoteCodeMismatch = Boolean(quoteReturnedCode && quoteReturnedCode !== "0" && quoteReturnedCode !== insCode);
  const codeMismatch = echoedCodes.some((item) => item !== insCode) || quoteCodeMismatch;
  const isinMismatch = Boolean(expectedInstrumentId && infoInstrumentId && expectedInstrumentId !== infoInstrumentId);
  const quoteIsinMismatch = Boolean(expectedInstrumentId && quoteInstrumentId && expectedInstrumentId !== quoteInstrumentId);
  const identityStatus: InstrumentIdentityStatus = codeMismatch || isinMismatch || quoteIsinMismatch
    ? "mismatch"
    : echoedCodes.includes(insCode) || Boolean(expectedInstrumentId && infoInstrumentId === expectedInstrumentId)
      ? "matched"
      : "not_echoed";
  const sector = isRecord(info?.sector) ? info?.sector as Record<string, unknown> : {};
  const subSector = isRecord(info?.subSector) ? info?.subSector as Record<string, unknown> : {};
  const epsInfo = isRecord(info?.eps) ? info.eps : {};
  const identityData = {
    symbol: text(info?.lVal18AFC ?? identity?.lVal18AFC ?? info?.symbol),
    companyName: text(info?.lVal30 ?? identity?.lVal30 ?? info?.companyName),
    instrumentId,
    companyIsin: text(info?.cIsin ?? identity?.cIsin),
    sector: text(sector.lSecVal ?? sector.lSecVal18 ?? sector.name ?? info?.sectorName),
    subSector: text(subSector.lSecVal ?? subSector.name ?? info?.subSectorName),
    market: text(info?.flowTitle ?? info?.marketTitle ?? info?.market),
    board: text(info?.cgrValCotTitle ?? info?.marketTypeTitle ?? info?.boardTitle ?? info?.board),
    eps: numeric(epsInfo.estimatedEPS ?? epsInfo.epsValue ?? info?.estimatedEPS ?? info?.EPS),
    pe: numeric(info?.pe ?? info?.PClosingPerEPS),
    sectorPe: numeric(epsInfo.sectorPE ?? info?.sectorPE),
    baseVolume: numeric(info?.baseVol ?? info?.baseVolume),
  };
  const sourceStatus = {
    instrumentInfo: settled[0].status === "rejected" ? "unavailable" as const : info ? "ok" as const : "schema_unrecognized" as const,
    instrumentIdentity: settled[1].status === "rejected" ? "unavailable" as const : identity ? "ok" as const : "schema_unrecognized" as const,
    codalByInsCode: settled[2].status === "rejected" ? "unavailable" as const : codalRows ? "ok" as const : "schema_unrecognized" as const,
    supervisorMessages: settled[3].status === "rejected" ? "unavailable" as const : messageRows ? "ok" as const : "schema_unrecognized" as const,
  };
  const anySource = Boolean(info || identity || codalRows || messageRows || quoteEvidence);
  const status: InstrumentIntelligence["status"] = identityStatus === "mismatch"
    ? "blocked"
    : !anySource ? "unavailable"
      : identityStatus === "matched" && info && quoteEvidence?.quote.status === "reachable" ? "ready" : "partial";
  return {
    status,
    insCode,
    requestedSymbol,
    receivedAt,
    identityStatus,
    identity: identityData,
    identityChecks: {
      infoInsCode,
      identityInsCode,
      expectedInstrumentId,
      infoInstrumentId,
      quoteInstrumentId,
    },
    quoteEvidence,
    announcements: normalizeNotices(codalRows ?? []),
    messages: normalizeMessages(messageRows ?? []),
    sourceStatus,
    tradeSignalsAllowed: false,
    notes: [
      "InsCode کلید اصلی دریافت است؛ نام نماد به‌تنهایی برای ادغام داده‌ها کافی نیست.",
      identityStatus === "matched" ? "هویت ابزار با InsCode برگشتی یا ISIN ابزار تطبیق داده شد." :
        identityStatus === "mismatch" ? "ناسازگاری هویت شناسایی شد؛ ادغام شواهد و تحلیل این ابزار مسدود است." :
          "پاسخ منبع InsCode/ISIN قابل تطبیق را برنگرداند؛ هویت هنوز تأیید نشده است.",
      "زمان دریافت گوشی فقط زمان دریافت است؛ زمان منبع نامزد یا ناموجود، تازگی بازار را اثبات نمی‌کند.",
      "اطلاعیه‌ها از مسیر TSETMC با InsCode درخواست شده‌اند؛ تطبیق نماد/عنوان به‌تنهایی جای شناسه ابزار را نمی‌گیرد.",
      "هیچ سفارش معاملاتی ثبت، ویرایش یا لغو نمی‌شود.",
    ],
  };
}
