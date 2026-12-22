import { addWatchlistSymbol, removeWatchlistSymbol } from "./watchlist";
import { calculateSymbolChange, filterMarketSymbols } from "./symbol-detail";
import type { MarketWatchNormalizedRow } from "./marketwatch";
import type { BuildInfo } from "./build-info.generated";

export type VersionCheckResult = { id: string; title: string; status: "passed" | "failed"; details: string };
const sampleRow: MarketWatchNormalizedRow = {
  symbol: "فملی", normalizedSymbol: "فملی", isin: null, instrumentCode: null, companyIsin: null,
  sourceEventDate: null, sourceEventTime: null, sourceTimestampCandidate: null,
  sourceTimestampStatus: "not_provided", orderBookCandidateKeys: [], description: "ملی صنایع مس ایران",
  last: 105, close: 104, first: 100, yesterday: 100, low: 99, high: 106,
  tradeCount: 10, volume: 1000, turnover: 100000, lastSource: "pdv", closeSource: "pcl",
  hasCurrentPrice: true, hasAnyPrice: true, hasPositiveActivity: true, activityStatus: "positive",
};
export function runVersionSelfChecks(appVersion: string, build: BuildInfo): VersionCheckResult[] {
  const results: VersionCheckResult[] = [];
  const add = (id: string, title: string, ok: boolean, details: string) => results.push({ id, title, status: ok ? "passed" : "failed", details });
  add("version", "هماهنگی نسخه برنامه و اطلاعات ساخت", appVersion === build.version && build.versionCode > 0, `App ${appVersion} / Build ${build.version} / code ${build.versionCode}`);
  add("identity", "وجود شناسه یکتای ساخت", /^[0-9a-f]{40}$/i.test(build.commit) && /^\d+$/.test(build.runId) && Number.isFinite(Date.parse(build.builtAt)), `commit=${build.commit}; run=${build.runId}; time=${build.builtAt}`);
  add("manifest", "ثبت فهرست تغییرات همین نسخه", build.features.length > 0, `Feature entries: ${build.features.length}`);
  const change = calculateSymbolChange(sampleRow);
  add("symbol-math", "محاسبه تغییر قیمت نماد", change === 5, `Expected 5%; received ${change}`);
  const filtered = filterMarketSymbols([sampleRow], "صنایع مس");
  add("symbol-search", "جست‌وجوی نماد و شرح ابزار", filtered.length === 1 && filtered[0].symbol === "فملی", `Matched rows: ${filtered.length}`);
  const added = addWatchlistSymbol([], "فملی");
  const duplicate = addWatchlistSymbol(added.symbols, " فملی ");
  const removed = removeWatchlistSymbol(added.symbols, "فملی");
  add("watchlist", "افزودن، جلوگیری از تکرار و حذف واچ‌لیست", added.status === "added" && duplicate.status === "duplicate" && removed.length === 0, `add=${added.status}; duplicate=${duplicate.status}; remaining=${removed.length}`);
  add("ci", "کنترل‌های CI پیش از بسته‌بندی APK", build.ciChecks === "passed", `CI checks: ${build.ciChecks}`);
  return results;
}
export function formatVersionReport(appVersion: string, build: BuildInfo, checks: VersionCheckResult[]): string {
  const passed = checks.filter((item) => item.status === "passed").length;
  return [
    "SADI TRADER AI | Version Verification Report",
    `App version: ${appVersion}`, `Android versionCode: ${build.versionCode}`,
    `Branch: ${build.branch}`, `Commit: ${build.commit}`,
    `GitHub Actions run: ${build.runId} (attempt ${build.runAttempt})`,
    `Build time UTC: ${build.builtAt}`, `CI checks: ${build.ciChecks}`,
    `Device self-checks: ${passed}/${checks.length} passed`, "",
    "Included changes:", ...build.features.map((feature) => `- ${feature}`), "",
    ...checks.map((item) => `${item.status.toUpperCase()} | ${item.title} | ${item.details}`), "",
    "Manual device UI checks still require user confirmation. This report does not prove market-data freshness and does not place orders.",
  ].join("\n");
}
