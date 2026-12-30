export type AgahPageSnapshot = {
  title: string;
  url: string;
  capturedAt: string;
  text: string;
  tables: string[][];
};

export const MAX_AGAH_PAGES = 30;
export const MAX_AGAH_TOTAL_TEXT = 60000;

export type AgahScanSummary = {
  status: "idle" | "running" | "completed" | "limit_reached" | "stopped" | "failed";
  attemptedPages: number;
  capturedPages: number;
  failedPages: number;
  discoveredLinks: number;
  queuedLinks: number;
  skippedLinks: number;
  maxPages: number;
  startedAt: string | null;
  finishedAt: string | null;
};

export const EMPTY_AGAH_SCAN_SUMMARY: AgahScanSummary = {
  status: "idle", attemptedPages: 0, capturedPages: 0, failedPages: 0,
  discoveredLinks: 0, queuedLinks: 0, skippedLinks: 0, maxPages: 25,
  startedAt: null, finishedAt: null,
};

function pageKey(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    parsed.searchParams.sort();
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return url.trim();
  }
}

function mergeVisibleTables(previous: string[][], next: string[][]): string[][] {
  const merged = previous.map((table) => [...table]);
  for (const incoming of next) {
    if (!incoming.length) continue;
    const header = (incoming[0] ?? "").trim();
    const matchingIndex = merged.findIndex((table) => (table[0] ?? "").trim() === header);
    if (matchingIndex < 0) {
      merged.push([...incoming]);
      continue;
    }
    const target = merged[matchingIndex];
    const seen = new Set(target);
    for (const row of incoming.slice(1)) {
      if (!seen.has(row)) {
        target.push(row);
        seen.add(row);
      }
    }
  }
  return merged.slice(0, 12);
}

/** Merges additional visible rows from repeated captures of the same URL. */
export function upsertAgahSnapshot(
  pages: AgahPageSnapshot[],
  next: AgahPageSnapshot,
): AgahPageSnapshot[] {
  const key = pageKey(next.url);
  const existing = pages.findIndex((page) => pageKey(page.url) === key);
  const updated = [...pages];
  if (existing >= 0) {
    const previous = updated[existing];
    const textParts = [...new Set([previous.text, next.text].filter(Boolean))];
    updated[existing] = {
      ...next,
      text: textParts.join("\n").slice(0, MAX_AGAH_TOTAL_TEXT),
      tables: mergeVisibleTables(previous.tables, next.tables),
    };
  } else {
    updated.push(next);
  }
  return updated.slice(-MAX_AGAH_PAGES);
}

export function buildAgahShortReport(pages: AgahPageSnapshot[], scan?: AgahScanSummary): string {
  const totalCharacters = pages.reduce((sum, page) => sum + page.text.length, 0);
  const totalTables = pages.reduce((sum, page) => sum + page.tables.length, 0);
  const lines = [
    "SADI TRADER AI | گزارش دریافت اطلاعات آگاه",
    `صفحات ثبت‌شده: ${pages.length} از حداکثر ${MAX_AGAH_PAGES} صفحه در این نشست`,
    `جدول‌های دریافت‌شده: ${totalTables} | متن: ${totalCharacters.toLocaleString("fa-IR")} نویسه`,
    "روش دریافت: پیمایش خودکار پیوندهای داخلی امن و ثبت صفحات قابل دسترس؛ تکمیل کل حساب تضمین نشده است.",
    scan ? `پیمایش: ${scan.status} | تلاش: ${scan.attemptedPages} | ثبت موفق: ${scan.capturedPages} | خطا: ${scan.failedPages} | لینک پیدا‌شده: ${scan.discoveredLinks} | لینک صف: ${scan.queuedLinks} | کنارگذاشته‌شده: ${scan.skippedLinks}` : "جزئیات پیمایش در این گزارش موجود نیست.",
    scan?.startedAt ? `شروع پیمایش: ${scan.startedAt}` : "",
    scan?.finishedAt ? `پایان پیمایش: ${scan.finishedAt}` : "",
    "وضعیت پوشش: اسکن خودکار کل حساب انجام نشده؛ پیوندهای داخلی قابل مشاهده بررسی می‌شوند و صفحات پویا، محدودشده، فاقد پیوند یا خارج از سقف پیمایش ممکن است جا بمانند.",
    ...pages.slice(-8).map((page, index) =>
      `${index + 1}. ${page.title || "صفحه بدون عنوان"} | ${page.tables.length} جدول | ${page.text.length} نویسه | ${new Date(page.capturedAt).toLocaleString("fa-IR")}`,
    ),
    "زمان گزارش: " + new Date().toLocaleString("fa-IR"),
  ];
  return lines.join("\n");
}

export function serializeAgahRawData(pages: AgahPageSnapshot[], scan?: AgahScanSummary): string {
  const budget = MAX_AGAH_TOTAL_TEXT;
  let remaining = budget;
  const snapshots = pages.map((page) => {
    const text = page.text.slice(0, Math.max(0, remaining));
    remaining -= text.length;
    return {
      title: page.title,
      url: page.url,
      capturedAt: page.capturedAt,
      text,
      textTruncated: text.length < page.text.length,
      tables: page.tables.slice(0, 12).map((table) => table.slice(0, 30)),
    };
  });
  return JSON.stringify({
    reportType: "SADI_AGAH_VISIBLE_PAGE_COLLECTION",
    reportVersion: 1,
    coverage: "automatic_internal_readonly_navigation",
    completeAccountScan: false,
    pageCount: pages.length,
    textBudget: budget,
    textTruncated: pages.some((page, index) => snapshots[index].textTruncated),
    scan: scan ?? null,
    snapshots,
  }, null, 2);
}

export type AgahAnalysisPage = {
  title: string;
  url: string;
  capturedAt: string;
  visibleText: string;
  visibleTables: string[][];
  truncated: boolean;
};

export function prepareAgahPagesForAnalysis(pages: AgahPageSnapshot[]): {
  pages: AgahAnalysisPage[];
  totalPages: number;
  includedPages: number;
  truncated: boolean;
} {
  // Keep metadata for every captured page, while allocating a bounded shared
  // content budget so the offline model does not overflow its context window.
  const totalContentBudget = 6000;
  const perPageBudget = pages.length ? Math.max(100, Math.floor(totalContentBudget / pages.length)) : 0;
  let truncated = false;
  const prepared = pages.map((page) => {
    let remaining = perPageBudget;
    const textBudget = Math.floor(perPageBudget * 0.6);
    const visibleText = page.text.slice(0, textBudget);
    remaining -= visibleText.length;
    const visibleTables: string[][] = [];
    let tableContentTruncated = false;
    for (const table of page.tables.slice(0, 4)) {
      if (remaining <= 0) break;
      const visibleRows: string[] = [];
      for (const cell of table.slice(0, 12)) {
        if (remaining <= 0) break;
        const value = String(cell).slice(0, Math.min(100, remaining));
        if (value.length < String(cell).length) tableContentTruncated = true;
        visibleRows.push(value);
        remaining -= value.length;
      }
      if (visibleRows.length) visibleTables.push(visibleRows);
    }
    const includedTableCells = visibleTables.reduce((sum, table) => sum + table.length, 0);
    const pageTruncated = visibleText.length < page.text.length || tableContentTruncated ||
      visibleTables.length < page.tables.length ||
      includedTableCells < page.tables.reduce((sum, table) => sum + table.length, 0);
    truncated = truncated || pageTruncated;
    return {
      title: page.title,
      url: page.url,
      capturedAt: page.capturedAt,
      visibleText,
      visibleTables,
      truncated: pageTruncated,
    };
  });
  return { pages: prepared, totalPages: pages.length, includedPages: prepared.length, truncated };
}
