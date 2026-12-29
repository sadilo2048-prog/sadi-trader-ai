import type { MarketWatchNormalizedRow } from "./marketwatch";
import { normalizeTickerSymbol } from "./marketwatch";

export const FMLI_SYMBOL = "فملی";
export const MONITOR_INTERVAL_MS = 5 * 60 * 1000;
export const MONITOR_HISTORY_LIMIT = 72;
export const MONITOR_DUPLICATE_WINDOW_MS = 90 * 1000;
export const MONITOR_STALE_CANDIDATE_MS = 30 * 60 * 1000;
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
export type MonitorClassification = "insufficient" | "possible_accumulation" | "possible_distribution" | "normal_turnover";
export type SourceFreshnessAssessment = "unavailable" | "invalid" | "unverified" | "candidate_old" | "candidate_future";

export type SymbolMonitorAssessment = {
  status: "insufficient" | "stable" | "attention";
  current: SymbolObservation | null;
  previous: SymbolObservation | null;
  priceChangePct: number | null;
  volumeDelta: number | null;
  turnoverDelta: number | null;
  elapsedMs: number | null;
  volumePerMinute: number | null;
  turnoverPerMinute: number | null;
  baselineActivityPerMinute: number | null;
  activityRatio: number | null;
  classification: MonitorClassification;
  classificationReason: string;
  sourceFreshness: SourceFreshnessAssessment;
  sourceAgeMs: number | null;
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
function elapsedBetween(current: SymbolObservation, previous: SymbolObservation): number | null {
  const now = Date.parse(current.receivedAt), before = Date.parse(previous.receivedAt);
  if (!Number.isFinite(now) || !Number.isFinite(before) || now <= before) return null;
  if (marketDay(current.receivedAt) !== marketDay(previous.receivedAt)) return null;
  const elapsed = now - before;
  return elapsed <= 2 * 60 * 60 * 1000 ? elapsed : null;
}
function sameSnapshot(a: SymbolObservation, b: SymbolObservation): boolean {
  return normalizeTickerSymbol(a.symbol) === normalizeTickerSymbol(b.symbol) &&
    a.last === b.last && a.close === b.close && a.volume === b.volume &&
    a.turnover === b.turnover && a.tradeCount === b.tradeCount &&
    a.sourceTimestamp === b.sourceTimestamp && a.sourceTimestampStatus === b.sourceTimestampStatus;
}
/** Skip identical transport snapshots captured within 90 seconds; later unchanged samples remain useful stability evidence. */
export function appendUniqueObservation(history: SymbolObservation[], observation: SymbolObservation): { history: SymbolObservation[]; duplicate: boolean } {
  const last = history[history.length - 1];
  if (last && sameSnapshot(last, observation)) {
    const now = Date.parse(observation.receivedAt), before = Date.parse(last.receivedAt);
    if (Number.isFinite(now) && Number.isFinite(before) && now >= before && now - before <= MONITOR_DUPLICATE_WINDOW_MS) {
      return { history, duplicate: true };
    }
  }
  const withoutSameReceiveTime = history.filter((item) => item.receivedAt !== observation.receivedAt);
  return { history: [...withoutSameReceiveTime, observation].slice(-MONITOR_HISTORY_LIMIT), duplicate: false };
}

export function deduplicateObservationHistory(history: SymbolObservation[]): SymbolObservation[] {
  return history.reduce<SymbolObservation[]>((unique, item) => appendUniqueObservation(unique, item).history, []);
}

export function buildSymbolObservation(rows: MarketWatchNormalizedRow[], symbol: string, receivedAt: string): SymbolObservation | null {
  const target = normalizeTickerSymbol(symbol);
  if (!target) return null;
  const matches = rows.filter((row) => (row.normalizedSymbol || normalizeTickerSymbol(row.symbol)) === target);
  if (matches.length !== 1) return null;
  const row = matches[0];
  return {
    symbol: row.symbol, receivedAt, last: finitePositive(row.last), close: finitePositive(row.close),
    volume: row.volume !== null && row.volume >= 0 ? row.volume : null,
    turnover: row.turnover !== null && row.turnover >= 0 ? row.turnover : null,
    tradeCount: row.tradeCount !== null && row.tradeCount >= 0 ? row.tradeCount : null,
    sourceTimestamp: row.sourceTimestampCandidate, sourceTimestampStatus: row.sourceTimestampStatus,
  };
}
export function buildFmliObservation(rows: MarketWatchNormalizedRow[], receivedAt: string): FmliObservation | null {
  return buildSymbolObservation(rows, FMLI_SYMBOL, receivedAt);
}
function median(values: number[]): number | null {
  const valid = values.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (!valid.length) return null;
  const middle = Math.floor(valid.length / 2);
  return valid.length % 2 ? valid[middle] : (valid[middle - 1] + valid[middle]) / 2;
}
function intervalActivityPerMinute(a: SymbolObservation, b: SymbolObservation): number | null {
  const elapsed = elapsedBetween(b, a);
  if (elapsed === null) return null;
  const turnoverDelta = a.turnover !== null && b.turnover !== null && b.turnover >= a.turnover ? b.turnover - a.turnover : null;
  const volumeDelta = a.volume !== null && b.volume !== null && b.volume >= a.volume ? b.volume - a.volume : null;
  const basis = turnoverDelta !== null && turnoverDelta > 0 ? turnoverDelta : volumeDelta;
  return basis !== null && basis > 0 ? basis / (elapsed / 60000) : null;
}
function assessSourceFreshness(current: SymbolObservation | null): { status: SourceFreshnessAssessment; ageMs: number | null } {
  if (!current) return { status: "unavailable", ageMs: null };
  if (current.sourceTimestampStatus === "invalid") return { status: "invalid", ageMs: null };
  if (!current.sourceTimestamp || current.sourceTimestampStatus === "not_provided") return { status: "unavailable", ageMs: null };
  const sourceTime = Date.parse(current.sourceTimestamp), receivedTime = Date.parse(current.receivedAt);
  if (!Number.isFinite(sourceTime) || !Number.isFinite(receivedTime)) return { status: "invalid", ageMs: null };
  const ageMs = receivedTime - sourceTime;
  if (ageMs < -2 * 60 * 1000) return { status: "candidate_future", ageMs };
  if (ageMs > MONITOR_STALE_CANDIDATE_MS) return { status: "candidate_old", ageMs };
  return { status: "unverified", ageMs };
}

export function assessSymbolMonitor(current: SymbolObservation | null, history: SymbolObservation[]): SymbolMonitorAssessment {
  const previous = history.length ? history[history.length - 1] : null;
  const currentPrice = current?.last ?? current?.close ?? null, previousPrice = previous?.last ?? previous?.close ?? null;
  const priceChangePct = currentPrice !== null && previousPrice !== null && previousPrice > 0
    ? ((currentPrice - previousPrice) / previousPrice) * 100 : null;
  const elapsedMs = current && previous ? elapsedBetween(current, previous) : null;
  const volumeDelta = elapsedMs !== null && current?.volume !== null && current?.volume !== undefined &&
    previous?.volume !== null && previous?.volume !== undefined && current.volume >= previous.volume ? current.volume - previous.volume : null;
  const turnoverDelta = elapsedMs !== null && current?.turnover !== null && current?.turnover !== undefined &&
    previous?.turnover !== null && previous?.turnover !== undefined && current.turnover >= previous.turnover ? current.turnover - previous.turnover : null;
  const minutes = elapsedMs === null ? null : elapsedMs / 60000;
  const volumePerMinute = minutes && volumeDelta !== null ? volumeDelta / minutes : null;
  const turnoverPerMinute = minutes && turnoverDelta !== null ? turnoverDelta / minutes : null;
  const baselineRates: number[] = [];
  const priorPairs = history.slice(-6);
  for (let index = 1; index < priorPairs.length; index += 1) {
    const rate = intervalActivityPerMinute(priorPairs[index - 1], priorPairs[index]);
    if (rate !== null) baselineRates.push(rate);
  }
  const baselineActivityPerMinute = median(baselineRates);
  const currentActivityPerMinute = turnoverPerMinute !== null && turnoverPerMinute > 0 ? turnoverPerMinute : volumePerMinute;
  const activityRatio = baselineActivityPerMinute !== null && currentActivityPerMinute !== null
    ? currentActivityPerMinute / baselineActivityPerMinute : null;
  let classification: MonitorClassification = "insufficient";
  let classificationReason = "برای طبقه‌بندی، حداقل دو بازه تاریخی معتبر و یک بازه فعلی با زمان‌سنجی قابل‌مقایسه لازم است.";
  if (activityRatio !== null && priceChangePct !== null) {
    if (activityRatio >= 1.5 && priceChangePct >= 0.3) {
      classification = "possible_accumulation";
      classificationReason = "نرخ گردش معاملات حداقل ۱٫۵ برابر خط مبنای اخیر است و قیمت رشد کرده؛ فقط انباشت احتمالی، نه اثبات ورود پول.";
    } else if (activityRatio >= 1.5 && priceChangePct <= -0.3) {
      classification = "possible_distribution";
      classificationReason = "نرخ گردش معاملات حداقل ۱٫۵ برابر خط مبنای اخیر است و قیمت افت کرده؛ فقط توزیع احتمالی، نه اثبات خروج پول.";
    } else if (activityRatio < 1.5) {
      classification = "normal_turnover";
      classificationReason = "نرخ گردش معاملات نسبت به خط مبنای اخیر جهش معنادار ندارد.";
    } else {
      classificationReason = "فعالیت معاملات بالا رفته اما قیمت جهت مشخصی ندارد؛ تفکیک انباشت از توزیع ممکن نیست.";
    }
  }
  const sourceFreshness = assessSourceFreshness(current);
  const alerts: string[] = [];
  if (priceChangePct !== null && priceChangePct <= -1) alerts.push("افت قیمت حداقل ۱٪ نسبت به snapshot قبلی؛ فشار فروش را بررسی کن.");
  if (priceChangePct !== null && priceChangePct >= 1) alerts.push("افزایش قیمت حداقل ۱٪ نسبت به snapshot قبلی؛ پایداری تقاضا را بررسی کن.");
  if (activityRatio !== null && activityRatio >= 1.5) alerts.push(`نرخ فعالیت معاملات ${activityRatio.toFixed(2)} برابر خط مبنای اخیر شده است؛ جهت آن به‌تنهایی از حجم قابل استنتاج نیست.`);
  if (sourceFreshness.status === "invalid") alerts.push("زمان نامزد منبع نامعتبر است؛ تازگی داده قابل ارزیابی نیست.");
  if (sourceFreshness.status === "candidate_old") alerts.push("زمان نامزد منبع بیش از ۳۰ دقیقه از زمان دریافت عقب‌تر است؛ داده احتمالاً قدیمی است اما timestamp هنوز تأیید نشده.");
  if (sourceFreshness.status === "candidate_future") alerts.push("زمان نامزد منبع جلوتر از زمان دریافت دستگاه است؛ اختلاف ساعت یا داده نامعتبر بررسی شود.");
  const limitations = [
    "زمان دریافت گوشی، timestamp منبع نیست؛ تازگی قیمت همچنان تأییدنشده است.",
    "زمان منبع فقط نامزد است و تا اعتبارسنجی مستقل، حتی timestamp ظاهراً معتبر نیز تأییدشده محسوب نمی‌شود.",
    "داده MarketWatch عمومی فعلی، تفکیک خرید و فروش حقیقی/حقوقی را ارائه نمی‌کند؛ جریان خالص پول حقیقی ناموجود است.",
    "انباشت/توزیع فقط برچسب احتمالی مبتنی بر نرخ گردش معاملات و تغییر قیمت است؛ بدون داده سمت خریدار/فروشنده قابل اثبات نیست.",
    "پایش دوره‌ای فقط تا وقتی برنامه در پیش‌زمینه و پایش روشن است اجرا می‌شود؛ پس‌زمینه/بسته‌بودن برنامه تضمین نمی‌شود.",
  ];
  return {
    status: !current || !previous ? "insufficient" : alerts.length ? "attention" : "stable",
    current, previous, priceChangePct, volumeDelta, turnoverDelta, elapsedMs, volumePerMinute, turnoverPerMinute,
    baselineActivityPerMinute, activityRatio, classification, classificationReason,
    sourceFreshness: sourceFreshness.status, sourceAgeMs: sourceFreshness.ageMs, alerts, limitations,
  };
}
export function assessFmliMonitor(current: FmliObservation | null, history: FmliObservation[]): FmliMonitorAssessment {
  return assessSymbolMonitor(current, history);
}

export function buildSymbolMonitorReport(symbol: string, history: SymbolObservation[], assessment: SymbolMonitorAssessment): string {
  const number = (value: number | null) => value === null || !Number.isFinite(value)
    ? "ناموجود" : new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 }).format(value);
  const pct = assessment.priceChangePct === null ? "ناموجود" : `${number(assessment.priceChangePct)}٪`;
  const classificationLabel = assessment.classification === "possible_accumulation" ? "انباشت احتمالی"
    : assessment.classification === "possible_distribution" ? "توزیع احتمالی"
      : assessment.classification === "normal_turnover" ? "گردش عادی معاملات" : "داده ناکافی برای طبقه‌بندی";
  const freshnessLabel = assessment.sourceFreshness === "unavailable" ? "ناموجود"
    : assessment.sourceFreshness === "invalid" ? "نامعتبر"
      : assessment.sourceFreshness === "candidate_old" ? "نامزد قدیمی؛ تأییدنشده"
        : assessment.sourceFreshness === "candidate_future" ? "نامزد جلوتر از ساعت دستگاه" : "نامزد؛ تأییدنشده";
  const lines = [
    "گزارش کامل پایش نماد — SADI TRADER AI", `نماد: ${symbol}`,
    `زمان تهیه گزارش: ${new Date().toLocaleString("fa-IR")}`,
    `وضعیت: ${assessment.status === "attention" ? "نیازمند توجه" : assessment.status === "stable" ? "بدون هشدار آستانه‌ای" : "داده ناکافی"}`,
    `تعداد نمونه‌های ذخیره‌شده: ${history.length}`, "", "خلاصه آخرین نمونه",
    `زمان دریافت: ${assessment.current?.receivedAt ?? "ناموجود"}`,
    `آخرین قیمت: ${number(assessment.current?.last ?? null)}`,
    `قیمت پایانی: ${number(assessment.current?.close ?? null)}`,
    `تغییر نسبت به نمونه قبلی: ${pct}`,
    `فاصله زمانی دو نمونه: ${assessment.elapsedMs === null ? "ناموجود" : number(assessment.elapsedMs / 60000) + " دقیقه"}`,
    `تغییر حجم: ${number(assessment.volumeDelta)}`,
    `نرخ حجم در دقیقه: ${number(assessment.volumePerMinute)}`,
    `تغییر ارزش معاملات: ${number(assessment.turnoverDelta)}`,
    `نرخ ارزش معاملات در دقیقه: ${number(assessment.turnoverPerMinute)}`,
    `نسبت فعالیت به خط مبنای اخیر: ${assessment.activityRatio === null ? "ناموجود" : number(assessment.activityRatio) + " برابر"}`,
    `طبقه‌بندی رفتاری: ${classificationLabel}`, `دلیل طبقه‌بندی: ${assessment.classificationReason}`,
    `حجم تجمعی: ${number(assessment.current?.volume ?? null)}`,
    `ارزش تجمعی معاملات: ${number(assessment.current?.turnover ?? null)}`,
    `تعداد معاملات: ${number(assessment.current?.tradeCount ?? null)}`,
    `زمان نامزد منبع: ${assessment.current?.sourceTimestamp ?? "ناموجود"} (${assessment.current?.sourceTimestampStatus ?? "ناموجود"})`,
    `ارزیابی تازگی منبع: ${freshnessLabel}`, "", "هشدارها",
    ...(assessment.alerts.length ? assessment.alerts.map((item) => `- ${item}`) : ["- هشدار آستانه‌ای ثبت نشده است."]),
    "", "تاریخچه نمونه‌ها (قدیمی به جدید)",
    ...history.map((item, index) => `${index + 1}. ${item.receivedAt} | آخرین: ${number(item.last)} | پایانی: ${number(item.close)} | حجم: ${number(item.volume)} | ارزش: ${number(item.turnover)} | معاملات: ${number(item.tradeCount)}`),
    "", "محدودیت‌ها", ...assessment.limitations.map((item) => `- ${item}`),
    "- این گزارش صرفاً گزارش داده و طبقه‌بندی احتمالی است و توصیه یا دستور خرید و فروش محسوب نمی‌شود.",
  ];
  return lines.join("\n");
}
