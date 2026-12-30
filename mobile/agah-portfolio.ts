import type { AgahPageSnapshot } from "./agah-data";

export type AgahCurrencyUnit = "rial" | "toman" | null;

export type AgahPortfolioHolding = {
  symbol: string;
  quantity: number | null;
  averageCost: number | null;
  marketPrice: number | null;
  marketValue: number | null;
  pnl: number | null;
  currencyUnit: AgahCurrencyUnit;
  sourcePage: string;
  capturedAt: string;
};

export type AgahPortfolioAnalysis = {
  holdings: AgahPortfolioHolding[];
  cashBalance: number | null;
  holdingsMarketValue: number | null;
  totalPortfolioValue: number | null;
  holdingsCurrencyUnit: AgahCurrencyUnit;
  cashCurrencyUnit: AgahCurrencyUnit;
  totalCurrencyUnit: AgahCurrencyUnit;
  coverage: {
    status: "unavailable" | "partial" | "structured";
    capturedPages: number;
    recognizedPortfolioPages: number;
    recognizedCashRows: number;
    duplicateRows: number;
    conflictingRows: number;
    completeAccountScan: false;
  };
  warnings: string[];
};

type HoldingField = "symbol" | "quantity" | "averageCost" | "marketPrice" | "marketValue" | "pnl";

const HEADER_ALIASES: Record<HoldingField, string[]> = {
  symbol: ["نماد", "نام نماد", "نماد معاملاتی", "symbol", "ticker"],
  quantity: ["تعداد", "حجم", "مقدار", "quantity", "shares"],
  averageCost: ["بهای تمام شده", "میانگین قیمت خرید", "قیمت خرید", "average cost", "avg cost"],
  marketPrice: ["قیمت پایانی", "آخرین قیمت", "قیمت آخر", "قیمت بازار", "market price"],
  marketValue: ["ارزش روز", "ارزش بازار", "ارزش فعلی", "market value"],
  pnl: ["سود/زیان", "سود و زیان", "سود زیان", "profit loss"],
};

const CASH_LABELS = [
  "مانده قابل برداشت",
  "مانده نقد",
  "مانده وجه نقد",
  "قدرت خرید",
  "وجه نقد",
  "مانده حساب",
  "cash balance",
  "buying power",
];

function normalizeText(value: string): string {
  return value
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[\u200c\u200f\u202a-\u202e]/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Parses a displayed financial number without applying currency conversion. */
export function parseAgahFinancialNumber(value: string | null | undefined): number | null {
  if (value == null) return null;
  let normalized = value
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[٬,\s]/g, "")
    .replace(/٫/g, ".")
    .replace(/[−–]/g, "-")
    .replace(/ریال|تومان|irr|\u066a|%/gi, "");
  const parenthesized = /^\(.*\)$/.test(normalized);
  if (parenthesized) normalized = normalized.slice(1, -1);
  normalized = normalized.replace(/[^0-9.\-]/g, "");
  if (!normalized || normalized === "-" || normalized === "." || normalized === "-.") return null;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  return parenthesized ? -Math.abs(parsed) : parsed;
}

function detectCurrencyUnit(page: AgahPageSnapshot): AgahCurrencyUnit {
  const evidence = normalizeText(`${page.title} ${page.text} ${page.tables.flat().join(" ")}`);
  const hasToman = evidence.includes("تومان");
  const hasRial = evidence.includes("ریال");
  if (hasToman === hasRial) return null;
  return hasToman ? "toman" : "rial";
}

function splitCells(row: string): string[] {
  return row.split("|").map((cell) => cell.trim());
}

function findColumn(headers: string[], aliases: string[]): number {
  const normalizedHeaders = headers.map(normalizeText);
  const normalizedAliases = aliases.map(normalizeText);
  return normalizedHeaders.findIndex((header) =>
    normalizedAliases.some((alias) => header === alias || (alias.length >= 5 && header.includes(alias))),
  );
}

function sameHolding(a: AgahPortfolioHolding, b: AgahPortfolioHolding): boolean {
  return a.quantity === b.quantity &&
    a.averageCost === b.averageCost &&
    a.marketPrice === b.marketPrice &&
    a.marketValue === b.marketValue &&
    a.pnl === b.pnl &&
    a.currencyUnit === b.currencyUnit;
}

function parseCashRows(pages: AgahPageSnapshot[]): { balance: number | null; unit: AgahCurrencyUnit; rows: number; conflict: boolean } {
  const observations: Array<{ value: number; unit: AgahCurrencyUnit }> = [];
  for (const page of pages) {
    for (const table of page.tables) {
      if (table.length < 2) continue;
      const headers = splitCells(table[0]);
      const amountColumn = findColumn(headers, ["مبلغ", "مانده", "ارزش", "amount", "balance"]);
      for (const row of table.slice(1)) {
        const cells = splitCells(row);
        const label = normalizeText(cells[0] ?? "");
        if (!CASH_LABELS.some((alias) => label.includes(normalizeText(alias)))) continue;
        const amount = amountColumn >= 0
          ? parseAgahFinancialNumber(cells[amountColumn])
          : parseAgahFinancialNumber(cells.slice(1).reverse().find((cell) => parseAgahFinancialNumber(cell) !== null));
        if (amount !== null) observations.push({ value: amount, unit: detectCurrencyUnit(page) });
      }
    }
  }
  if (!observations.length) return { balance: null, unit: null, rows: 0, conflict: false };
  const first = observations[0];
  const conflict = observations.some((item) => item.value !== first.value || item.unit !== first.unit || item.unit === null);
  return { balance: conflict ? null : first.value, unit: conflict ? null : first.unit, rows: observations.length, conflict };
}

export function analyzeAgahPortfolio(pages: AgahPageSnapshot[]): AgahPortfolioAnalysis {
  const bySymbol = new Map<string, AgahPortfolioHolding>();
  const warnings: string[] = [];
  const conflictingSymbols = new Set<string>();
  let recognizedPortfolioPages = 0;
  let duplicateRows = 0;
  let conflictingRows = 0;

  for (const page of pages) {
    let pageHasRecognizedPortfolioTable = false;
    for (const table of page.tables) {
      if (table.length < 2) continue;
      const headers = splitCells(table[0]);
      const columns: Record<HoldingField, number> = {
        symbol: findColumn(headers, HEADER_ALIASES.symbol),
        quantity: findColumn(headers, HEADER_ALIASES.quantity),
        averageCost: findColumn(headers, HEADER_ALIASES.averageCost),
        marketPrice: findColumn(headers, HEADER_ALIASES.marketPrice),
        marketValue: findColumn(headers, HEADER_ALIASES.marketValue),
        pnl: findColumn(headers, HEADER_ALIASES.pnl),
      };
      if (columns.symbol < 0 || ![columns.quantity, columns.averageCost, columns.marketPrice, columns.marketValue, columns.pnl].some((index) => index >= 0)) {
        continue;
      }
      pageHasRecognizedPortfolioTable = true;
      for (const row of table.slice(1)) {
        const cells = splitCells(row);
        const symbol = (cells[columns.symbol] ?? "").trim();
        if (!symbol || normalizeText(symbol) === "نماد") continue;
        const holding: AgahPortfolioHolding = {
          symbol,
          quantity: columns.quantity >= 0 ? parseAgahFinancialNumber(cells[columns.quantity]) : null,
          averageCost: columns.averageCost >= 0 ? parseAgahFinancialNumber(cells[columns.averageCost]) : null,
          marketPrice: columns.marketPrice >= 0 ? parseAgahFinancialNumber(cells[columns.marketPrice]) : null,
          marketValue: columns.marketValue >= 0 ? parseAgahFinancialNumber(cells[columns.marketValue]) : null,
          pnl: columns.pnl >= 0 ? parseAgahFinancialNumber(cells[columns.pnl]) : null,
          currencyUnit: detectCurrencyUnit(page),
          sourcePage: page.title,
          capturedAt: page.capturedAt,
        };
        if ([holding.quantity, holding.averageCost, holding.marketPrice, holding.marketValue, holding.pnl].every((value) => value === null)) continue;
        const existing = bySymbol.get(symbol);
        if (!existing) {
          bySymbol.set(symbol, holding);
        } else if (sameHolding(existing, holding)) {
          duplicateRows += 1;
        } else {
          conflictingRows += 1;
          conflictingSymbols.add(symbol);
        }
      }
    }
    if (pageHasRecognizedPortfolioTable) recognizedPortfolioPages += 1;
  }

  const cash = parseCashRows(pages);
  if (cash.conflict) warnings.push("مقدار یا واحد پول مانده نقدی بین صفحات متناقض یا نامشخص است؛ مانده نقدی و ارزش کل محاسبه نشد.");
  if (conflictingRows) warnings.push("برای یک یا چند نماد، ردیف‌های متناقض ثبت شده‌اند؛ این نمادها برای جمع ارزش پرتفوی کنار گذاشته شدند.");
  if (duplicateRows) warnings.push("ردیف‌های کاملاً تکراری شناسایی شدند و برای جلوگیری از دوباره‌شماری حذف شدند.");
  if (!recognizedPortfolioPages) warnings.push("جدول پرتفوی با سرستون‌های قابل‌شناسایی پیدا نشد.");
  if (!cash.rows) warnings.push("مانده نقدی صریح در صفحات ثبت‌شده پیدا نشد؛ ارزش کل پرتفوی محاسبه نشد.");
  if (pages.length) warnings.push("این داده‌ها فقط از صفحات قابل مشاهده و ثبت‌شده با اقدام کاربر هستند؛ اسکن کامل حساب آگاه انجام نشده است.");

  const holdings = [...bySymbol.values()].map((holding) =>
    conflictingSymbols.has(holding.symbol) ? { ...holding, marketValue: null } : holding,
  );
  const holdingUnits = new Set(holdings.map((holding) => holding.currencyUnit));
  const holdingsCurrencyUnit: AgahCurrencyUnit = holdingUnits.size === 1 && !holdingUnits.has(null)
    ? [...holdingUnits][0] as AgahCurrencyUnit
    : null;
  const allHoldingValuesKnown = holdings.length > 0 &&
    holdings.every((holding) => holding.marketValue !== null) &&
    conflictingRows === 0 && holdingsCurrencyUnit !== null;
  const holdingsMarketValue = allHoldingValuesKnown
    ? holdings.reduce((sum, holding) => sum + (holding.marketValue ?? 0), 0)
    : null;
  const cashBalance = cash.conflict ? null : cash.balance;
  const cashCurrencyUnit = cash.conflict ? null : cash.unit;
  const currencyCompatible = holdingsCurrencyUnit !== null && cashCurrencyUnit !== null && holdingsCurrencyUnit === cashCurrencyUnit;
  if (holdings.length && holdingsCurrencyUnit === null) warnings.push("واحد پول ارزش دارایی‌ها مشخص یا یکسان نیست؛ جمع ارزش دارایی‌ها محاسبه نشد.");
  if (cashBalance !== null && cashCurrencyUnit === null) warnings.push("واحد پول مانده نقدی مشخص نیست.");
  if (holdingsCurrencyUnit !== null && cashCurrencyUnit !== null && !currencyCompatible) warnings.push("واحد پول دارایی‌ها و موجودی نقد یکسان نیست؛ ارزش کل محاسبه نشد.");
  const totalPortfolioValue = holdingsMarketValue !== null && cashBalance !== null && currencyCompatible
    ? holdingsMarketValue + cashBalance
    : null;
  const status: AgahPortfolioAnalysis["coverage"]["status"] =
    holdings.length === 0 && cashBalance === null ? "unavailable"
      : holdingsMarketValue !== null && cashBalance !== null && currencyCompatible && conflictingRows === 0 ? "structured"
        : "partial";

  return {
    holdings,
    cashBalance,
    holdingsMarketValue,
    totalPortfolioValue,
    holdingsCurrencyUnit,
    cashCurrencyUnit,
    totalCurrencyUnit: totalPortfolioValue !== null ? holdingsCurrencyUnit : null,
    coverage: {
      status,
      capturedPages: pages.length,
      recognizedPortfolioPages,
      recognizedCashRows: cash.rows,
      duplicateRows,
      conflictingRows,
      completeAccountScan: false,
    },
    warnings,
  };
}

/** Human-readable, evidence-only summary. Unknown values are never rendered as zero. */
export function buildAgahPortfolioSummary(analysis: AgahPortfolioAnalysis): string {
  const formatMoney = (value: number | null, unit: AgahCurrencyUnit): string => {
    if (value === null) return "نامشخص";
    const amount = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 }).format(value);
    const unitLabel = unit === "toman" ? "تومان" : unit === "rial" ? "ریال" : "واحد نامشخص";
    return `${amount} ${unitLabel}`;
  };
  const statusLabel = analysis.coverage.status === "structured"
    ? "داده ساختاریافته؛ پوشش حساب همچنان ناقص است"
    : analysis.coverage.status === "partial"
      ? "اطلاعات ناقص؛ برای جمع‌بندی نهایی کافی نیست"
      : "اطلاعات پرتفوی قابل‌شناسایی نیست";
  return [
    "خلاصه ساختاریافته پرتفوی آگاه",
    `وضعیت: ${statusLabel}`,
    `صفحات ثبت‌شده: ${analysis.coverage.capturedPages}`,
    `تعداد نمادهای شناسایی‌شده: ${analysis.holdings.length}`,
    `ارزش روز دارایی‌ها: ${formatMoney(analysis.holdingsMarketValue, analysis.holdingsCurrencyUnit)}`,
    `موجودی نقد: ${formatMoney(analysis.cashBalance, analysis.cashCurrencyUnit)}`,
    `ارزش کل پرتفوی: ${formatMoney(analysis.totalPortfolioValue, analysis.totalCurrencyUnit)}`,
    `ردیف تکراری: ${analysis.coverage.duplicateRows} | ردیف متناقض: ${analysis.coverage.conflictingRows}`,
    "اسکن کامل حساب: انجام نشده",
    ...analysis.warnings,
  ].join("\n");
}
