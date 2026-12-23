export type AgahPageSnapshot = {
  title: string;
  url: string;
  capturedAt: string;
  text: string;
  tables: string[][];
};

export const MAX_AGAH_PAGES = 30;
export const MAX_AGAH_TOTAL_TEXT = 60000;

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

/** Adds a visible-page snapshot or refreshes the existing entry for the same URL. */
export function upsertAgahSnapshot(
  pages: AgahPageSnapshot[],
  next: AgahPageSnapshot,
): AgahPageSnapshot[] {
  const key = pageKey(next.url);
  const existing = pages.findIndex((page) => pageKey(page.url) === key);
  const updated = [...pages];
  if (existing >= 0) updated[existing] = next;
  else updated.push(next);
  return updated.slice(-MAX_AGAH_PAGES);
}

export function buildAgahShortReport(pages: AgahPageSnapshot[]): string {
  const totalCharacters = pages.reduce((sum, page) => sum + page.text.length, 0);
  const totalTables = pages.reduce((sum, page) => sum + page.tables.length, 0);
  const lines = [
    "SADI TRADER AI | گزارش دریافت اطلاعات آگاه",
    `صفحات ثبت‌شده: ${pages.length} از حداکثر ${MAX_AGAH_PAGES} صفحه در این نشست`,
    `جدول‌های دریافت‌شده: ${totalTables} | متن: ${totalCharacters.toLocaleString("fa-IR")} نویسه`,
    "روش دریافت: پیمایش و ثبت دستی صفحات قابل مشاهده؛ اسکن خودکار کل حساب انجام نشده است.",
    "وضعیت پوشش: ناقص تا زمانی که همه صفحات مرتبط موردنیاز کاربر باز و ثبت شوند.",
    ...pages.slice(-8).map((page, index) =>
      `${index + 1}. ${page.title || "صفحه بدون عنوان"} | ${page.tables.length} جدول | ${page.text.length} نویسه | ${new Date(page.capturedAt).toLocaleString("fa-IR")}`,
    ),
    "زمان گزارش: " + new Date().toLocaleString("fa-IR"),
  ];
  return lines.join("\n");
}

export function serializeAgahRawData(pages: AgahPageSnapshot[]): string {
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
    coverage: "user_guided_visible_pages_only",
    completeAccountScan: false,
    pageCount: pages.length,
    textBudget: budget,
    textTruncated: pages.some((page, index) => snapshots[index].textTruncated),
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
