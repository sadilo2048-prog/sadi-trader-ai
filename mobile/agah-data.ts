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
