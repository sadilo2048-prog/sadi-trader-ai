import type { MarketWatchNormalizedRow } from "./marketwatch";
import { normalizeTickerSymbol } from "./marketwatch";

export const FMLI_SYMBOL = "فملی";
export const FMLI_MONITOR_INTERVAL_MS = 5 * 60 * 1000;
export const FMLI_HISTORY_LIMIT = 72;

export type FmliObservation = {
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

export type FmliMonitorAssessment = {
  status: "insufficient" | "stable" | "attention";
  current: FmliObservation | null;
  previous: FmliObservation | null;
  priceChangePct: number | null;
  volumeDelta: number | null;
  turnoverDelta: number | null;
  alerts: string[];
  limitations: string[];
};

function finitePositive(value: number | null): number | null {
  return value !== null && Number.isFinite(value) && value > 0 ? value : null;
}

function marketDay(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "";
  return new Date(date.getTime() + 3.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function buildFmliObservation(
  rows: MarketWatchNormalizedRow[],
  receivedAt: string,
): FmliObservation | null {
  const matches = rows.filter((row) =>
    (row.normalizedSymbol || normalizeTickerSymbol(row.symbol)) === normalizeTickerSymbol(FMLI_SYMBOL),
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

export function assessFmliMonitor(
  current: FmliObservation | null,
  history: FmliObservation[],
): FmliMonitorAssessment {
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
