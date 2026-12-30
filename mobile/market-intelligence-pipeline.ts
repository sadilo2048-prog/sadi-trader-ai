import { normalizeTickerSymbol, type MarketWatchNormalizedRow } from "./marketwatch";
import type { MarketSnapshot } from "./market-data-pipeline";
import type { TsetmcEvidence } from "./tsetmc-client";
import type { CodalLetterDetail, CodalSearchResult } from "./codal-client";

export type IntegratedSymbolEvidence = {
  symbol: string;
  instrumentCode: string | null;
  tsetmc: TsetmcEvidence | null;
  codalSearch: CodalSearchResult | null;
  latestCodalDetail: CodalLetterDetail | null;
  errors: string[];
};

export type IntegratedMarketIntelligence = {
  status: "ready" | "partial" | "unavailable";
  startedAt: string;
  finishedAt: string;
  marketSnapshot: MarketSnapshot;
  symbols: IntegratedSymbolEvidence[];
  summary: string[];
  completeWatchlist: boolean;
};

export type IntegratedScanDependencies = {
  fetchMarket: () => Promise<MarketSnapshot>;
  fetchTsetmc: (instrumentCode: string) => Promise<TsetmcEvidence>;
  searchCodal: (symbol: string) => Promise<CodalSearchResult>;
  readCodal: (tracingNo: number) => Promise<CodalLetterDetail | null>;
  now?: () => Date;
  onProgress?: (completed: number, total: number, symbol: string) => void;
};

/**
 * Collects public market, TSETMC instrument, and Codal evidence for the
 * locally selected watchlist. Calls are user-triggered, sequential by symbol,
 * and read-only. Missing sources remain missing; no sample data is substituted.
 */
export async function collectIntegratedMarketIntelligence(
  watchlist: string[],
  marketRows: MarketWatchNormalizedRow[],
  dependencies: IntegratedScanDependencies,
  maxSymbols = 8,
): Promise<IntegratedMarketIntelligence> {
  const now = dependencies.now ?? (() => new Date());
  const startedAt = now().toISOString();
  const seenSymbols = new Set<string>();
  const uniqueSymbols: string[] = [];
  for (const rawSymbol of watchlist) {
    const symbol = rawSymbol.trim();
    const key = normalizeTickerSymbol(symbol);
    if (!symbol || !key || seenSymbols.has(key)) continue;
    seenSymbols.add(key);
    uniqueSymbols.push(symbol);
  }
  const expectedUniqueCount = uniqueSymbols.length;
  const selectedSymbols = uniqueSymbols.slice(0, Math.max(1, Math.min(8, Math.trunc(maxSymbols) || 8)));

  let marketSnapshot: MarketSnapshot;
  try {
    marketSnapshot = await dependencies.fetchMarket();
  } catch (error) {
    const message = error instanceof Error ? error.message : "دریافت snapshot بازار ناموفق بود.";
    throw new Error(message || "دریافت snapshot بازار ناموفق بود.");
  }

  const rowsBySymbol = new Map<string, MarketWatchNormalizedRow[]>();
  for (const row of marketSnapshot.rows.length ? marketSnapshot.rows : marketRows) {
    const key = normalizeTickerSymbol(row.symbol);
    if (!key) continue;
    const group = rowsBySymbol.get(key) ?? [];
    group.push(row);
    rowsBySymbol.set(key, group);
  }

  const symbols: IntegratedSymbolEvidence[] = [];
  for (let index = 0; index < selectedSymbols.length; index += 1) {
    const symbol = selectedSymbols[index];
    const matches = rowsBySymbol.get(normalizeTickerSymbol(symbol)) ?? [];
    const instrumentCode = matches.length === 1 && matches[0].instrumentCode
      ? String(matches[0].instrumentCode).trim()
      : null;
    const entry: IntegratedSymbolEvidence = {
      symbol,
      instrumentCode,
      tsetmc: null,
      codalSearch: null,
      latestCodalDetail: null,
      errors: [],
    };

    if (matches.length > 1) entry.errors.push("هویت نماد در snapshot مبهم است؛ دریافت جزئیات TSETMC مسدود شد.");
    else if (!instrumentCode) entry.errors.push("کد عددی ابزار در snapshot موجود نیست؛ شواهد جزئی TSETMC دریافت نشد.");
    else {
      try {
        entry.tsetmc = await dependencies.fetchTsetmc(instrumentCode);
        if (entry.tsetmc.status === "blocked") entry.errors.push("تطبیق هویت ابزار TSETMC ناموفق است.");
        else if (entry.tsetmc.status !== "ready") entry.errors.push("شواهد TSETMC ناقص است.");
      } catch (error) {
        entry.errors.push(error instanceof Error ? error.message : "دریافت TSETMC ناموفق بود.");
      }
    }

    try {
      entry.codalSearch = await dependencies.searchCodal(symbol);
      if (entry.codalSearch.status !== "ok") {
        entry.errors.push(entry.codalSearch.error ?? "جستجوی کدال موفق نبود.");
      } else {
        const latest = entry.codalSearch.letters[0];
        if (latest?.hasHtml && Number.isSafeInteger(latest.tracingNo) && latest.tracingNo > 0) {
          entry.latestCodalDetail = await dependencies.readCodal(latest.tracingNo);
          if (!entry.latestCodalDetail || entry.latestCodalDetail.status !== "ok") {
            entry.errors.push(entry.latestCodalDetail?.error ?? "متن ساختاریافته آخرین اطلاعیه کدال در دسترس نیست.");
          }
        }
      }
    } catch (error) {
      entry.errors.push(error instanceof Error ? error.message : "دریافت کدال ناموفق بود.");
    }

    symbols.push(entry);
    dependencies.onProgress?.(index + 1, selectedSymbols.length, symbol);
  }

  const sourceSuccesses = symbols.reduce((sum, item) =>
    sum + Number(item.tsetmc?.status === "ready") +
      Number(item.codalSearch?.status === "ok"), 0);
  const sourceAttempts = symbols.length * 2;
  const status = sourceSuccesses === 0 ? "unavailable"
    : sourceSuccesses === sourceAttempts && marketSnapshot.status === "ready" ? "ready"
      : "partial";
  const summary = [
    `Snapshot بازار: ${marketSnapshot.status} · ${marketSnapshot.recordCount} ردیف · دریافت ${marketSnapshot.receivedAt}`,
    `نمادهای واچ‌لیست بررسی‌شده: ${symbols.length} از ${expectedUniqueCount}`,
    `TSETMC آماده: ${symbols.filter((item) => item.tsetmc?.status === "ready").length}`,
    `جستجوی کدال موفق: ${symbols.filter((item) => item.codalSearch?.status === "ok").length}`,
    `متن اطلاعیه ساختاریافته: ${symbols.filter((item) => item.latestCodalDetail?.status === "ok").length}`,
    "تازگی داده منبع فقط در صورت timestamp معتبر و مستقل تأیید می‌شود؛ زمان دریافت گوشی جایگزین آن نیست.",
    "این گردآوری فقط‌خواندنی است و هیچ سفارش یا عملیات حساب کارگزاری انجام نمی‌دهد.",
  ];
  return {
    status,
    startedAt,
    finishedAt: now().toISOString(),
    marketSnapshot,
    symbols,
    summary,
    completeWatchlist: symbols.length === expectedUniqueCount,
  };
}
