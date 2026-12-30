import { analyzeAgahPortfolio, buildAgahPortfolioSummary } from "./agah-portfolio";
import type { AgahPageSnapshot } from "./agah-data";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const portfolio: AgahPageSnapshot = {
  title: "پرتفوی",
  url: "https://online.agah.com/portfolio",
  capturedAt: "2026-12-27T08:00:00.000Z",
  text: "واحد مبالغ: تومان",
  tables: [
    [
      "نماد | تعداد | بهای تمام شده | قیمت پایانی | ارزش روز | سود/زیان",
      "فولاد | ۱٬۰۰۰ | ۲٬۵۰۰ | ۲٬۷۰۰ | ۲٬۷۰۰٬۰۰۰ | ۲۰۰٬۰۰۰",
      "فملی | ۵۰۰ | ۷٬۰۰۰ | ۶٬۸۰۰ | ۳٬۴۰۰٬۰۰۰ | -۱۰۰٬۰۰۰",
    ],
  ],
};
const cash: AgahPageSnapshot = {
  title: "مانده نقدی",
  url: "https://online.agah.com/cash",
  capturedAt: "2026-12-27T08:01:00.000Z",
  text: "واحد مبالغ: تومان",
  tables: [["عنوان | مبلغ", "مانده قابل برداشت | ۱٬۲۵۰٬۰۰۰"]],
};

const result = analyzeAgahPortfolio([portfolio, cash]);
assert(result.holdings.length === 2, "should recognize two explicit holdings");
assert(result.holdings[0].symbol === "فولاد", "should preserve the symbol");
assert(result.holdings[0].quantity === 1000, "should normalize Persian digits and separators");
assert(result.holdings[0].marketValue === 2700000, "should parse explicit market value");
assert(result.cashBalance === 1250000, "should parse explicitly labeled cash");
assert(result.holdingsMarketValue === 6100000, "should sum explicit holding market values");
assert(result.totalPortfolioValue === 7350000, "should sum holdings and cash only when both are known");
assert(result.coverage.completeAccountScan === false, "user-guided captures must never claim a complete account scan");
const summary = buildAgahPortfolioSummary(result);
assert(summary.includes("ارزش کل") && summary.includes("تومان"), "summary should include the explicit total and currency");
assert(summary.split("\n").length > 4, "summary should contain readable line breaks");

const incomplete = analyzeAgahPortfolio([{ ...portfolio, tables: [["نماد | تعداد", "فولاد | ۱٬۰۰۰"]] }]);
assert(incomplete.holdings.length === 1, "should retain a holding with partial evidence");
assert(incomplete.holdings[0].marketValue === null, "must not infer a missing market value");
assert(incomplete.totalPortfolioValue === null, "must not invent a total when required values are missing");
assert(incomplete.coverage.status === "partial", "must disclose partial evidence");
const incompleteSummary = buildAgahPortfolioSummary(incomplete);
assert(incompleteSummary.includes("نامشخص"), "summary must show missing financial values as unavailable");

const mismatchedCurrency = analyzeAgahPortfolio([portfolio, { ...cash, text: "واحد مبالغ: ریال" }]);
assert(mismatchedCurrency.totalPortfolioValue === null, "must not add portfolio and cash values with mismatched currency units");

const unknownCurrency = analyzeAgahPortfolio([{ ...portfolio, text: "" }, { ...cash, text: "" }]);
assert(unknownCurrency.totalPortfolioValue === null, "must not calculate totals when currency units are missing");

const multipleTables = analyzeAgahPortfolio([{ ...portfolio, tables: [...portfolio.tables, ...portfolio.tables] }]);
assert(multipleTables.coverage.recognizedPortfolioPages === 1, "recognizedPortfolioPages should count pages, not tables");

const duplicate = analyzeAgahPortfolio([portfolio, portfolio]);
assert(duplicate.holdings.length === 2, "identical observations across pages should not double-count");
assert(duplicate.coverage.duplicateRows >= 2, "duplicate observations should be counted");

console.log("Agah portfolio parser tests passed");
