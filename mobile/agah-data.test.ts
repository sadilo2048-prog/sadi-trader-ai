import {
  buildAgahShortReport,
  prepareAgahPagesForAnalysis,
  serializeAgahRawData,
  upsertAgahSnapshot,
  type AgahPageSnapshot,
} from "./agah-data";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const page = (url: string, title: string, capturedAt = "2026-12-23T10:00:00.000Z"): AgahPageSnapshot => ({
  title, url, capturedAt, text: "اطلاعات قابل مشاهده", tables: [["نماد", "ارزش"], ["فولاد", "100"]],
});

const first = page("https://online.agah.com/portfolio", "پرتفوی");
const second = page("https://online.agah.com/watchlist", "دیدبان");
const one = upsertAgahSnapshot([], first);
assert(one.length === 1, "first capture should append");
const two = upsertAgahSnapshot(one, second);
assert(two.length === 2, "second URL should append");
const refreshed = upsertAgahSnapshot(two, page("https://online.agah.com/portfolio#top", "پرتفوی تازه"));
assert(refreshed.length === 2, "same URL with hash should update, not duplicate");
assert(refreshed[0].title === "پرتفوی تازه", "same URL should refresh page metadata");
const repeatedClock = upsertAgahSnapshot([first], {
  ...first,
  capturedAt: "2026-12-23T10:01:00.000Z",
  text: "اطلاعات قابل مشاهده با ساعت تازه",
});
assert(repeatedClock[0].text === "اطلاعات قابل مشاهده با ساعت تازه", "same-page text should use the latest capture instead of concatenating repeated full-page dumps");

const scrollFirst: AgahPageSnapshot = {
  ...first,
  tables: [["نماد | تعداد", "فولاد | 100"]],
};
const scrollSecond: AgahPageSnapshot = {
  ...scrollFirst,
  url: "https://online.agah.com/portfolio#scroll-2",
  capturedAt: "2026-12-23T10:05:00.000Z",
  tables: [["نماد | تعداد", "فملی | 200"]],
};
const mergedScroll = upsertAgahSnapshot([scrollFirst], scrollSecond);
assert(mergedScroll.length === 1, "scroll captures from the same page should remain one page entry");
assert(mergedScroll[0].tables[0].length === 3, "scroll captures should merge unique visible rows instead of replacing earlier rows");
assert(mergedScroll[0].tables[0][2] === "فملی | 200", "newly visible rows should be appended");


const report = buildAgahShortReport(refreshed);
assert(report.includes("صفحات ثبت‌شده: 2"), "short report should show page coverage");
assert(report.includes("اسکن خودکار کل حساب انجام نشده"), "short report must disclose incomplete coverage");

const raw = JSON.parse(serializeAgahRawData(refreshed)) as { pageCount: number; completeAccountScan: boolean; snapshots: unknown[] };
assert(raw.pageCount === 2 && raw.snapshots.length === 2, "raw report should include all pages");
assert(raw.completeAccountScan === false, "raw report must not claim full account scan");

const many = Array.from({ length: 35 }, (_, i) => page(`https://online.agah.com/p/${i}`, `صفحه ${i}`));
assert(upsertAgahSnapshot([], many[0]).length === 1, "sanity check");
let capped: AgahPageSnapshot[] = [];
for (const item of many) capped = upsertAgahSnapshot(capped, item);
assert(capped.length === 30, "collection should be capped at 30 pages");
console.log("Agah data tests passed");

const analysis = prepareAgahPagesForAnalysis(Array.from({ length: 10 }, (_, i) => ({
  ...page(`https://online.agah.com/analysis/${i}`, `تحلیل ${i}`),
  text: "متن".repeat(2000),
  tables: Array.from({ length: 4 }, () => Array.from({ length: 10 }, () => "سلول".repeat(100))),
})));
assert(analysis.totalPages === 10 && analysis.includedPages === 10, "analysis payload should retain metadata for every page");
assert(analysis.truncated, "analysis payload must disclose content truncation");
assert(analysis.pages.every((item) => item.visibleText.length <= 360), "analysis page text should be bounded by the shared budget");

import { buildAgahExtractionScript } from "./agah-dom-extractor";
const extractionScript = buildAgahExtractionScript(12000, 12, 30);
assert(extractionScript.includes("[role='grid']"), "extractor should recognize accessible grids");
assert(extractionScript.includes(".ag-row"), "extractor should recognize AG Grid rows");
assert(extractionScript.includes(".MuiDataGrid-row"), "extractor should recognize Material UI grid rows");
assert(extractionScript.includes("seenRows"), "extractor should deduplicate rows across nested containers");
assert(extractionScript.includes("cells.some(Boolean)"), "extractor should skip only rows that contain no cell values");
assert(!extractionScript.includes(".filter(Boolean)"), "extractor must preserve empty cell positions for correct column mapping");
assert(extractionScript.includes("SADI_AGAH_VISIBLE_PAGE"), "extractor should preserve the mobile message contract");
assert(extractionScript.includes("menuCandidates"), "extractor should inspect explicitly marked navigation menu controls");
assert(extractionScript.includes("control.click()"), "extractor should expand collapsed navigation menus only");
assert(extractionScript.includes("[data-href]"), "extractor should recognize visible route links exposed through data attributes");
assert(extractionScript.includes("blocked.test(label)"), "extractor should exclude visible trade/action links");
console.log("Agah DOM extraction tests passed");
