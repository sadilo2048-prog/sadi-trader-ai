export type CodalLetterSummary = {
  tracingNo: number;
  symbol: string;
  company: string;
  title: string;
  sentAt: string;
  publishedAt: string | null;
  letterCode: string;
  url: string;
  pdfUrl: string | null;
  excelUrl: string | null;
  hasHtml: boolean;
  hasAttachment: boolean;
  underSupervision: boolean;
};
export type CodalSearchResult = {
  status: "ok" | "blocked" | "unavailable" | "schema_unrecognized";
  symbol: string;
  total: number;
  page: number;
  letters: CodalLetterSummary[];
  receivedAt: string;
  error: string | null;
};
export type CodalLetterDetail = {
  status: "ok" | "metadata_only" | "blocked" | "unavailable";
  letter: CodalLetterSummary;
  reportTitle: string | null;
  periodMonths: number | null;
  periodEnd: string | null;
  audited: boolean | null;
  unitNote: string | null;
  sheets: Array<{ id: number; name: string }>;
  tables: Array<{ title: string; rows: string[] }>;
  text: string | null;
  truncated: boolean;
  error: string | null;
};

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
type CodalClientOptions = { fetcher?: FetchLike; minIntervalMs?: number; cooldownMs?: number };
const SEARCH_URL = "https://search.codal.ir/api/search";
const SITE_URL = "https://www.codal.ir";
const DEFAULT_MIN_INTERVAL_MS = 2200;
const DEFAULT_COOLDOWN_MS = 60_000;
const CACHE_SEARCH_MS = 120_000;
const CACHE_LETTER_MS = 60 * 60_000;
const MAX_TEXT_CHARS = 16_000;

function asciiDigits(value: unknown): string {
  return String(value ?? "")
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
}
function cleanText(value: unknown): string {
  return asciiDigits(value).replace(/[يى]/g, "ی").replace(/ك/g, "ک")
    .replace(/[\u200e\u200f]/g, "").replace(/\s+/g, " ").trim();
}
function toAbsolute(path: unknown): string | null {
  const value = String(path ?? "").trim();
  if (!value) return null;
  try { return new URL(value, SITE_URL).toString(); } catch { return null; }
}
function parseDate(value: string | undefined, name: string): string | undefined {
  if (!value) return undefined;
  const normalized = asciiDigits(value).replace(/-/g, "/");
  const match = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(normalized);
  if (!match || Number(match[1]) < 1300 || Number(match[1]) > 1500 ||
      Number(match[2]) < 1 || Number(match[2]) > 12 ||
      Number(match[3]) < 1 || Number(match[3]) > 31) {
    throw new Error(`${name} باید تاریخ شمسی مانند ۱۴۰۵/۰۷/۰۱ باشد.`);
  }
  return `${match[1]}/${match[2].padStart(2, "0")}/${match[3].padStart(2, "0")}`;
}
function balancedJson(source: string, marker: string): unknown | null {
  const markerIndex = source.indexOf(marker);
  if (markerIndex < 0) return null;
  const start = source.indexOf("{", markerIndex + marker.length);
  if (start < 0) return null;
  let depth = 0, quoted = false, escaped = false;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') quoted = false;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      try { return JSON.parse(source.slice(start, i + 1)); } catch { return null; }
    }
  }
  return null;
}
function stripHtml(source: string): string {
  return cleanText(source.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n").replace(/<\/p\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"').replace(/&#39;/gi, "'"));
}
function normalizeLetter(row: Record<string, unknown>): CodalLetterSummary {
  return {
    tracingNo: Number(row.TracingNo),
    symbol: cleanText(row.Symbol),
    company: cleanText(row.CompanyName),
    title: cleanText(row.Title),
    sentAt: cleanText(row.SentDateTime),
    publishedAt: row.PublishDateTime && row.PublishDateTime !== row.SentDateTime ? cleanText(row.PublishDateTime) : null,
    letterCode: cleanText(row.LetterCode),
    url: toAbsolute(row.Url) ?? "",
    pdfUrl: row.HasPdf ? toAbsolute(row.PdfUrl) : null,
    excelUrl: row.HasExcel ? toAbsolute(row.ExcelUrl) : null,
    hasHtml: Boolean(row.HasHtml),
    hasAttachment: Boolean(row.HasAttachment),
    underSupervision: Boolean(row.UnderSupervision),
  };
}
function buildSearchParams(options: {
  symbol?: string; category?: number; letterType?: number; title?: string;
  fromDate?: string; toDate?: string; periodMonths?: number; tracingNo?: number; page?: number;
}): URLSearchParams {
  const hasFilter = Boolean(options.symbol || options.category || options.letterType || options.title ||
    options.fromDate || options.toDate || options.periodMonths || options.tracingNo);
  const values: Record<string, string> = {
    Audited: "true", AuditorRef: "-1", Category: String(options.category ?? -1),
    Childs: "true", CompanyState: "-1", CompanyType: "-1", Consolidatable: "true",
    IsNotAudited: "false", Length: String(options.periodMonths ?? -1),
    LetterType: String(options.letterType ?? -1), Mains: "true", NotAudited: "true",
    NotConsolidatable: "true", PageNumber: String(options.page ?? 1), Publisher: "false",
    ReportingType: "-1", TracingNo: String(options.tracingNo ?? -1), search: String(hasFilter),
    Symbol: options.symbol ?? "", Subject: options.title ?? "",
    FromDate: options.fromDate ?? "", ToDate: options.toDate ?? "",
  };
  return new URLSearchParams(values);
}

export class CodalClient {
  private readonly fetcher: FetchLike;
  private readonly minIntervalMs: number;
  private readonly cooldownMs: number;
  private queue: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;
  private blockedUntil = 0;
  private cache = new Map<string, { expiresAt: number; value: unknown }>();

  constructor(options: CodalClientOptions = {}) {
    this.fetcher = options.fetcher ?? fetch;
    this.minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
    this.cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
  }

  private async request(url: string, kind: "json" | "text", ttlMs: number): Promise<unknown> {
    const key = `${kind}:${url}`;
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    let resolveQueue!: () => void;
    const previous = this.queue;
    this.queue = new Promise<void>((resolve) => { resolveQueue = resolve; });
    await previous;
    try {
      const now = Date.now();
      if (now < this.blockedUntil) throw new Error(`کدال به دلیل محدودیت درخواست موقتاً متوقف است؛ ${Math.ceil((this.blockedUntil - now) / 1000)} ثانیه دیگر تلاش نکنید.`);
      const waitMs = Math.max(0, this.minIntervalMs - (now - this.lastRequestAt));
      if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
      const response = await this.fetcher(url, {
        method: "GET",
        headers: {
          Accept: kind === "json" ? "application/json, text/plain, */*" : "text/html,application/xhtml+xml",
          "Accept-Language": "fa-IR,fa;q=0.9,en;q=0.8",
          Referer: SITE_URL + "/",
        },
      });
      this.lastRequestAt = Date.now();
      if (response.status === 429) {
        this.blockedUntil = Date.now() + this.cooldownMs;
        throw new Error("کدال محدودیت ۴۲۹ یا کپچا داده است؛ هیچ تلاش مجدد خودکاری انجام نمی‌شود.");
      }
      if (response.status === 403) throw new Error("کدال دسترسی این اتصال را رد کرد؛ احتمال محدودیت جغرافیایی یا ضدربات وجود دارد.");
      if (!response.ok) throw new Error(`پاسخ کدال معتبر نیست: HTTP ${response.status}`);
      const value = kind === "json" ? await response.json() : await response.text();
      this.cache.set(key, { expiresAt: Date.now() + ttlMs, value });
      return value;
    } finally {
      resolveQueue();
    }
  }

  async searchLetters(options: {
    symbol: string; category?: number; letterType?: number; title?: string;
    fromDate?: string; toDate?: string; periodMonths?: number; page?: number;
  }): Promise<CodalSearchResult> {
    const symbol = cleanText(options.symbol);
    if (!symbol) throw new Error("نماد برای جستجوی کدال الزامی است.");
    const params = buildSearchParams({
      ...options,
      symbol,
      fromDate: parseDate(options.fromDate, "fromDate"),
      toDate: parseDate(options.toDate, "toDate"),
    });
    const url = `${SEARCH_URL}/v2/q?${params.toString()}`;
    const receivedAt = new Date().toISOString();
    try {
      const body = await this.request(url, "json", CACHE_SEARCH_MS) as Record<string, unknown>;
      if (!Array.isArray(body?.Letters)) {
        return { status: "schema_unrecognized", symbol, total: 0, page: options.page ?? 1, letters: [], receivedAt, error: "ساختار پاسخ کدال تغییر کرده است." };
      }
      return {
        status: "ok", symbol, total: Number(body.Total ?? 0), page: options.page ?? 1,
        letters: body.Letters.filter((row): row is Record<string, unknown> => Boolean(row && typeof row === "object"))
          .map(normalizeLetter),
        receivedAt, error: null,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "خطای نامشخص";
      return {
        status: /۴۲۹|موقتاً متوقف|رد کرد|جغرافیایی/.test(message) ? "blocked" : "unavailable",
        symbol, total: 0, page: options.page ?? 1, letters: [], receivedAt, error: message,
      };
    }
  }

  async readLetter(tracingNo: number): Promise<CodalLetterDetail | null> {
    if (!Number.isSafeInteger(tracingNo) || tracingNo <= 0) throw new Error("شماره پیگیری معتبر نیست.");
    const lookupUrl = `${SEARCH_URL}/v2/q?${buildSearchParams({ tracingNo }).toString()}`;
    try {
      const body = await this.request(lookupUrl, "json", CACHE_LETTER_MS) as Record<string, unknown>;
      const found = Array.isArray(body?.Letters)
        ? body.Letters.find((row) => row && typeof row === "object" && Number((row as Record<string, unknown>).TracingNo) === tracingNo) as Record<string, unknown> | undefined
        : undefined;
      if (!found) return null;
      const letter = normalizeLetter(found);
      if (!letter.url || !letter.hasHtml) {
        return {
          status: "metadata_only", letter, reportTitle: null, periodMonths: null,
          periodEnd: null, audited: null, unitNote: null, sheets: [], tables: [],
          text: null, truncated: false, error: null,
        };
      }
      const html = await this.request(letter.url, "text", CACHE_LETTER_MS) as string;
      const datasource = balancedJson(html, "var datasource = ") as Record<string, unknown> | null;
      if (!datasource) {
        const text = stripHtml(html);
        return {
          status: "metadata_only", letter, reportTitle: null, periodMonths: null,
          periodEnd: null, audited: null, unitNote: null, sheets: [],
          tables: [], text: text.slice(0, MAX_TEXT_CHARS), truncated: text.length > MAX_TEXT_CHARS,
          error: "جدول ساختاریافته در صفحه پیدا نشد؛ فقط متن قابل مشاهده استخراج شد.",
        };
      }
      const sheetRows = Array.isArray(datasource.sheets) ? datasource.sheets : [];
      const tables: Array<{ title: string; rows: string[] }> = [];
      for (const sheet of sheetRows) {
        if (!sheet || typeof sheet !== "object") continue;
        const s = sheet as Record<string, unknown>;
        const sheetTables = Array.isArray(s.tables) ? s.tables : [];
        for (const rawTable of sheetTables) {
          if (!rawTable || typeof rawTable !== "object") continue;
          const table = rawTable as Record<string, unknown>;
          const cells = Array.isArray(table.cells) ? table.cells : [];
          const grouped = new Map<number, Array<Record<string, unknown>>>();
          for (const rawCell of cells) {
            if (!rawCell || typeof rawCell !== "object") continue;
            const cell = rawCell as Record<string, unknown>;
            const rowId = Number(cell.rowSequence ?? 0);
            const group = grouped.get(rowId) ?? [];
            group.push(cell);
            grouped.set(rowId, group);
          }
          const lines: string[] = [];
          for (const [rowId, rowCells] of [...grouped.entries()].sort((a,b)=>a[0]-b[0])) {
            void rowId;
            if (!rowCells.some((cell) => cell.isVisible !== false)) continue;
            const values = rowCells.sort((a,b)=>Number(a.columnSequence??0)-Number(b.columnSequence??0))
              .map((cell)=>cleanText(cell.value));
            while (values.length && !values[values.length-1]) values.pop();
            if (values.length) lines.push(values.join(" | "));
          }
          if (lines.length) tables.push({ title: cleanText(table.title_Fa ?? s.title_Fa), rows: lines });
        }
      }
      const sheetsMatch = html.match(/<select[^>]*name="ctl00\$ddlTable"[\s\S]*?<\/select>/i);
      const sheets = sheetsMatch ? [...sheetsMatch[0].matchAll(/<option[^>]*value="(-?\d+)"[^>]*>([^<]*)/gi)]
        .map((match)=>({id:Number(match[1]),name:cleanText(match[2])})) : [];
      const unitMatch = html.match(/id="ctl00_pPriceNote"[^>]*>([^<]*)</i);
      const fullText = tables.map((table)=>`${table.title}\n${table.rows.join("\n")}`).join("\n\n");
      return {
        status: "ok", letter, reportTitle: cleanText(datasource.title_Fa),
        periodMonths: Number.isFinite(Number(datasource.period)) ? Number(datasource.period) : null,
        periodEnd: cleanText(datasource.periodEndToDate) || null,
        audited: typeof datasource.isAudited === "boolean" ? datasource.isAudited : null,
        unitNote: unitMatch ? cleanText(unitMatch[1]) : null,
        sheets, tables, text: fullText.slice(0, MAX_TEXT_CHARS),
        truncated: fullText.length > MAX_TEXT_CHARS, error: null,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "خطای نامشخص";
      return {
        status: /۴۲۹|موقتاً متوقف|رد کرد|جغرافیایی/.test(message) ? "blocked" : "unavailable",
        letter: {
          tracingNo, symbol: "", company: "", title: "", sentAt: "", publishedAt: null,
          letterCode: "", url: "", pdfUrl: null, excelUrl: null, hasHtml: false, hasAttachment: false, underSupervision: false,
        },
        reportTitle: null, periodMonths: null, periodEnd: null, audited: null,
        unitNote: null, sheets: [], tables: [], text: null, truncated: false, error: message,
      };
    }
  }
}

export const codalClient = new CodalClient();
