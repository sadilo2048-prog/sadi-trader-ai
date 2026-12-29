import type { MarketWatchNormalizedRow } from "./marketwatch";
import { normalizeTickerSymbol } from "./marketwatch";

export const FMLI_SYMBOL = "فملی";
export const MONITOR_INTERVAL_MS = 5 * 60 * 1000;
export const MONITOR_HISTORY_LIMIT = 72;
// Backward-compatible names for the original FMLI monitor.
export const FMLI_MONITOR_INTERVAL_MS = MONITOR_INTERVAL_MS;
export const FMLI_HISTORY_LIMIT = MONITOR_HISTORY_LIMIT;

export type SymbolObservation = {
  symbol: string;
  receivedAt: string;
  last: number | null;
  close: number | null;
  volume: number | null;
  turnover: number | null;
  tradeCount: number | null;
  sourceTimestamp: string | null;
  sourceTimestampStatus: MarketWatchNormalizedRow["sourceTimestampStatus"];
};
export type FmliObservation = SymbolObservation;

export type SymbolMonitorAssessment = {
  status: "insufficient" | "stable" | "attention";
  current: SymbolObservation | null;
  previous: SymbolObservation | null;
  priceChangePct: number | null;
  volumeDelta: number | null;
  turnoverDelta: number | null;
  alerts: string[];
  limitations: string[];
};
export type FmliMonitorAssessment = SymbolMonitorAssessment;

function finitePositive(value: number | null): number | null {
  return value !== null && Number.isFinite(value) && value > 0 ? value : null;
}

function marketDay(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  return new Date(date.getTime() + 3.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function buildSymbolObservation(
  rows: MarketWatchNormalizedRow[],
  symbol: string,
  receivedAt: string,
): SymbolObservation | null {
  const target = normalizeTickerSymbol(symbol);
  if (!target) return null;
  const matches = rows.filter((row) =>
    (row.normalizedSymbol || normalizeTickerSymbol(row.symbol)) === target,
  );
  if (matches.length !== 1) return null;
  const row = matches[0];
  return {
    symbol: row.symbol,
    receivedAt,
    last: finitePositive(row.last),
    close: finitePositive(row.close),
    volume: row.volume !== null && row.volume >= 0 ? row.volume : null,
    turnover: row.turnover !== null && row.turnover >= 0 ? row.turnover : null,
    tradeCount: row.tradeCount !== null && row.tradeCount >= 0 ? row.tradeCount : null,
    sourceTimestamp: row.sourceTimestampCandidate,
    sourceTimestampStatus: row.sourceTimestampStatus,
  };
}

export function buildFmliObservation(
  rows: MarketWatchNormalizedRow[],
  receivedAt: string,
): FmliObservation | null {
  return buildSymbolObservation(rows, FMLI_SYMBOL, receivedAt);
}

export function assessSymbolMonitor(
  current: SymbolObservation | null,
  history: SymbolObservation[],
): SymbolMonitorAssessment {
  const previous = history.length ? history[history.length - 1] : null;
  const currentPrice = current?.last ?? current?.close ?? null;
  const previousPrice = previous?.last ?? previous?.close ?? null;
  const priceChangePct = currentPrice !== null && previousPrice !== null && previousPrice > 0
    ? ((currentPrice - previousPrice) / previousPrice) * 100
    : null;
  const sameMarketDay = Boolean(current && previous && marketDay(current.receivedAt) === marketDay(previous.receivedAt));
  const volumeDelta = sameMarketDay && current?.volume !== null && current?.volume !== undefined &&
    previous?.volume !== null && previous?.volume !== undefined && current.volume >= previous.volume
    ? current.volume - previous.volume : null;
  const turnoverDelta = sameMarketDay && current?.turnover !== null && current?.turnover !== undefined &&
    previous?.turnover !== null && previous?.turnover !== undefined && current.turnover >= previous.turnover
    ? current.turnover - previous.turnover : null;
  const alerts: string[] = [];
  if (priceChangePct !== null && priceChangePct <= -1) alerts.push("افت قیمت حداقل ۱٪ نسبت به snapshot قبلی؛ فشار فروش را بررسی کن.");
  if (priceChangePct !== null && priceChangePct >= 1) alerts.push("افزایش قیمت حداقل ۱٪ نسبت به snapshot قبلی؛ پایداری تقاضا را بررسی کن.");
  if (volumeDelta !== null && volumeDelta > 0 && current?.volume && volumeDelta / Math.max(current.volume, 1) >= 0.25) {
    alerts.push("افزایش محسوس حجم از snapshot قبلی ثبت شد؛ جهت معاملات به‌تنهایی از حجم قابل استنتاج نیست.");
  }
  const limitations = [
    "زمان دریافت گوشی، timestamp منبع نیست؛ تازگی قیمت همچنان تأییدنشده است.",
    "داده MarketWatch عمومی فعلی، تفکیک خرید و فروش حقیقی/حقوقی را ارائه نمی‌کند؛ جریان خالص پول حقیقی ناموجود است.",
    "این پایش فقط تغییرات دو snapshot قابل‌مقایسه را گزارش می‌کند؛ هشدارها سیگنال خرید/فروش نیستند.",
    "پایش دوره‌ای فقط تا وقتی برنامه در پیش‌زمینه و پایش روشن است اجرا می‌شود؛ پس‌زمینه/بسته‌بودن برنامه تضمین نمی‌شود.",
  ];
  return {
    status: !current || !previous ? "insufficient" : alerts.length ? "attention" : "stable",
    current,
    previous,
    priceChangePct,
    volumeDelta,
    turnoverDelta,
    alerts,
    limitations,
  };
}

export function assessFmliMonitor(
  current: FmliObservation | null,
  history: FmliObservation[],
): FmliMonitorAssessment {
  return assessSymbolMonitor(current, history);
}

export function buildSymbolMonitorReport(
  symbol: string,
  history: SymbolObservation[],
  assessment: SymbolMonitorAssessment,
): string {
  const number = (value: number | null) => value === null || !Number.isFinite(value)
    ? "ناموجود" : new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 }).format(value);
  const pct = assessment.priceChangePct === null ? "ناموجود" : `${number(assessment.priceChangePct)}٪`;
  const lines = [
    "گزارش کامل پایش نماد — SADI TRADER AI",
    `نماد: ${symbol}`,
    `زمان تهیه گزارش: ${new Date().toLocaleString("fa-IR")}`,
    `وضعیت: ${assessment.status === "attention" ? "نیازمند توجه" : assessment.status === "stable" ? "بدون هشدار آستانه‌ای" : "داده ناکافی"}`,
    `تعداد نمونه‌های ذخیره‌شده: ${history.length}`,
    "",
    "خلاصه آخرین نمونه",
    `زمان دریافت: ${assessment.current?.receivedAt ?? "ناموجود"}`,
    `آخرین قیمت: ${number(assessment.current?.last ?? null)}`,
    `قیمت پایانی: ${number(assessment.current?.close ?? null)}`,
    `تغییر نسبت به نمونه قبلی: ${pct}`,
    `تغییر حجم از نمونه قبلی: ${number(assessment.volumeDelta)}`,
    `تغییر ارزش معاملات از نمونه قبلی: ${number(assessment.turnoverDelta)}`,
    `حجم تجمعی: ${number(assessment.current?.volume ?? null)}`,
    `ارزش تجمعی معاملات: ${number(assessment.current?.turnover ?? null)}`,
    `تعداد معاملات: ${number(assessment.current?.tradeCount ?? null)}`,
    `زمان نامزد منبع: ${assessment.current?.sourceTimestamp ?? "ناموجود"} (${assessment.current?.sourceTimestampStatus ?? "ناموجود"})`,
    "",
    "هشدارها",
    ...(assessment.alerts.length ? assessment.alerts.map((item) => `- ${item}`) : ["- هشدار آستانه‌ای ثبت نشده است."]),
    "",
    "تاریخچه نمونه‌ها (قدیمی به جدید)",
    ...history.map((item, index) =>
      `${index + 1}. ${item.receivedAt} | آخرین: ${number(item.last)} | پایانی: ${number(item.close)} | حجم: ${number(item.volume)} | ارزش: ${number(item.turnover)} | معاملات: ${number(item.tradeCount)}`,
    ),
    "",
    "محدودیت‌ها",
    ...assessment.limitations.map((item) => `- ${item}`),
    "- این گزارش صرفاً گزارش داده و هشدارهای آستانه‌ای است و توصیه یا دستور خرید و فروش محسوب نمی‌شود.",
  ];
  return lines.join("\n");
}
