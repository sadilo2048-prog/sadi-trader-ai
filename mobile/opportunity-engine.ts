import type { MarketWatchNormalizedRow } from "./marketwatch";
import { normalizeTickerSymbol } from "./marketwatch";
import type { SymbolObservation } from "./fmli-monitor";
import { calculateSymbolChange } from "./symbol-detail";
import { assessTradeReadiness, type EvidenceCoverage, type EvidenceFreshnessState, type ReadinessAssessment } from "./evidence-quality-gates";

export type OpportunityReadinessEvidence = {
  /** Must be produced by a validated source adapter; receive time is never sufficient. */
  freshness: EvidenceFreshnessState;
  coverage: EvidenceCoverage;
  identityUnique: boolean;
  conflictsResolved: boolean;
  /** Named domains that remain unavailable, e.g. order book or intraday candles. */
  missingEvidenceDomains?: string[];
};

export type ResearchInput = {
  symbol: string;
  row: MarketWatchNormalizedRow | null;
  history?: SymbolObservation[];
  readinessEvidence?: OpportunityReadinessEvidence;
};

export type ResearchComponent = {
  key: "liquidity" | "relative_activity" | "daily_momentum" | "recent_trend" | "range_risk" | "data_coverage";
  label: string;
  score: number | null;
  weight: number;
  explanation: string;
};

export type OpportunityResearchItem = {
  symbol: string;
  status: "ranked" | "insufficient" | "ambiguous" | "missing";
  researchPriorityScore: number | null;
  rank: number | null;
  confidence: "limited" | "low" | "insufficient";
  evidenceCoveragePct: number;
  components: ResearchComponent[];
  reasons: string[];
  limitations: string[];
  tradeAssessment: {
    /** This engine never grants order permission or creates a trade score. */
    status: "blocked";
    score: null;
    missing: string[];
    coverage: EvidenceCoverage;
    readiness: ReadinessAssessment;
  };
};

const COMPONENTS: Array<{ key: ResearchComponent["key"]; label: string; weight: number }> = [
  { key: "liquidity", label: "نقدشوندگی نسبی", weight: 0.20 },
  { key: "relative_activity", label: "فعالیت نسبی", weight: 0.10 },
  { key: "daily_momentum", label: "مومنتوم روزانه", weight: 0.20 },
  { key: "recent_trend", label: "روند نمونه‌های پایش", weight: 0.20 },
  { key: "range_risk", label: "ریسک دامنه روز", weight: 0.15 },
  { key: "data_coverage", label: "پوشش داده پایه", weight: 0.15 },
];

function notEvaluableReadiness(): ReadinessAssessment {
  return assessTradeReadiness({
    freshness: "unavailable",
    coverage: { required: 5, available: 0, missing: 5, stale: 0, invalid: 0, conflicting: 0 },
    identityUnique: false,
    conflictsResolved: false,
  });
}

function percentile(value: number, universe: number[]): number | null {
  const values = universe.filter((item) => Number.isFinite(item) && item >= 0).sort((a, b) => a - b);
  if (!values.length) return null;
  if (values.length === 1) return 50;
  let below = 0;
  let equal = 0;
  values.forEach((item) => {
    if (item < value) below += 1;
    else if (item === value) equal += 1;
  });
  return Math.round(((below + Math.max(0, equal - 1) / 2) / (values.length - 1)) * 100);
}

function clamp(value: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, value));
}

function validPositive(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value > 0;
}

function resolveRow(symbol: string, rows: MarketWatchNormalizedRow[]): { row: MarketWatchNormalizedRow | null; ambiguous: boolean } {
  const key = normalizeTickerSymbol(symbol);
  const matches = rows.filter((row) => (row.normalizedSymbol || normalizeTickerSymbol(row.symbol)) === key);
  return { row: matches.length === 1 ? matches[0] : null, ambiguous: matches.length > 1 };
}

/**
 * Relative research-priority ranking, not a buy/sell signal.
 * Missing inputs are omitted and weights are renormalized. Unknown source freshness
 * is always disclosed and never inferred from the phone's receive time.
 */
export function buildOpportunityResearch(
  inputs: ResearchInput[],
  marketUniverse: MarketWatchNormalizedRow[],
): OpportunityResearchItem[] {
  const turnoverUniverse = marketUniverse.map((row) => row.turnover).filter((value): value is number => value !== null && Number.isFinite(value) && value > 0);
  const volumeUniverse = marketUniverse.map((row) => row.volume).filter((value): value is number => value !== null && Number.isFinite(value) && value > 0);

  const items = inputs.map((input): OpportunityResearchItem => {
    const resolved = input.row ? { row: input.row, ambiguous: false } : resolveRow(input.symbol, marketUniverse);
    const row = resolved.row;
    const history = (input.history ?? []).filter((item) => normalizeTickerSymbol(item.symbol) === normalizeTickerSymbol(input.symbol));
    const missingTradeEvidence = [
      "تازگی معتبر و اختصاصی نماد تأیید نشده",
      "کندل‌های درون‌روزی معتبر در دسترس نیست",
      "دفتر سفارش اختصاصی و اعتبارسنجی‌شده در این ارزیابی موجود نیست",
      "فاصله خرید و فروش قابل اتکا موجود نیست",
      "جریان سفارش و داده حقیقی/حقوقی قابل اتکا کامل نیست",
    ];

    if (resolved.ambiguous) {
      return {
        symbol: input.symbol, status: "ambiguous", researchPriorityScore: null, rank: null,
        confidence: "insufficient", evidenceCoveragePct: 0, components: [],
        reasons: ["چند ردیف با نماد یکسان پیدا شد؛ برای جلوگیری از ترکیب ابزارها رتبه محاسبه نشد."],
        limitations: ["هویت ابزار مبهم است."],
        tradeAssessment: {
          status: "blocked",
          score: null,
          missing: missingTradeEvidence,
          coverage: { required: 5, available: 0, missing: 5, stale: 0, invalid: 0, conflicting: 0 },
          readiness: notEvaluableReadiness(),
        },
      };
    }
    if (!row) {
      return {
        symbol: input.symbol, status: "missing", researchPriorityScore: null, rank: null,
        confidence: "insufficient", evidenceCoveragePct: 0, components: [],
        reasons: ["نماد در snapshot فعلی پیدا نشد."],
        limitations: ["هیچ داده قیمت یا فعالیت قابل استفاده‌ای برای این نماد وجود ندارد."],
        tradeAssessment: {
          status: "blocked",
          score: null,
          missing: missingTradeEvidence,
          coverage: { required: 5, available: 0, missing: 5, stale: 0, invalid: 0, conflicting: 0 },
          readiness: notEvaluableReadiness(),
        },
      };
    }

    const currentPrice = row.last ?? row.close;
    const defaultMissingEvidenceDomains = [
      "کندل‌های درون‌روزی معتبر",
      "دفتر سفارش اختصاصی و اعتبارسنجی‌شده",
      "فاصله خرید و فروش قابل اتکا",
      "جریان سفارش و داده حقیقی/حقوقی قابل اتکا",
    ];
    // The current MarketWatch adapter exposes only an unverified timestamp candidate.
    // Therefore no row is promoted to fresh until a validated adapter supplies readinessEvidence.
    const readinessEvidence: OpportunityReadinessEvidence = input.readinessEvidence ?? {
      freshness: "unavailable",
      coverage: {
        required: 5,
        available: validPositive(currentPrice) ? 1 : 0,
        missing: validPositive(currentPrice) ? 4 : 5,
        stale: 0,
        invalid: 0,
        conflicting: 0,
      },
      identityUnique: Boolean(row.instrumentCode),
      conflictsResolved: true,
      missingEvidenceDomains: defaultMissingEvidenceDomains,
    };
    const readiness = assessTradeReadiness(readinessEvidence);
    const change = calculateSymbolChange(row);
    const lastHistory = history.length >= 2 ? history[history.length - 1] : null;
    const previousHistory = history.length >= 2 ? history[history.length - 2] : null;
    const lastHistoryPrice = lastHistory?.last ?? lastHistory?.close ?? null;
    const previousHistoryPrice = previousHistory?.last ?? previousHistory?.close ?? null;
    const recentChangePct = validPositive(lastHistoryPrice) && validPositive(previousHistoryPrice)
      ? ((lastHistoryPrice - previousHistoryPrice) / previousHistoryPrice) * 100
      : null;
    const rangePct = validPositive(currentPrice) && validPositive(row.low) && validPositive(row.high) && row.high >= row.low
      ? ((row.high - row.low) / currentPrice) * 100
      : null;

    const rawScores: Record<ResearchComponent["key"], number | null> = {
      liquidity: row.turnover !== null && row.turnover > 0 ? percentile(row.turnover, turnoverUniverse) : null,
      relative_activity: row.volume !== null && row.volume > 0 ? percentile(row.volume, volumeUniverse) : null,
      daily_momentum: change === null ? null : clamp(50 + change * 10),
      recent_trend: recentChangePct === null ? null : clamp(50 + recentChangePct * 20),
      range_risk: rangePct === null ? null : clamp(100 - rangePct * 10),
      data_coverage: [
        validPositive(currentPrice),
        validPositive(row.yesterday),
        row.volume !== null && row.volume >= 0,
        row.turnover !== null && row.turnover >= 0,
        validPositive(row.low) && validPositive(row.high),
        Boolean(row.instrumentCode),
      ].filter(Boolean).length / 6 * 100,
    };

    const components: ResearchComponent[] = COMPONENTS.map((definition) => {
      const score = rawScores[definition.key];
      const explanation = score === null
        ? "داده کافی برای محاسبه این مؤلفه وجود ندارد."
        : definition.key === "liquidity"
          ? "جایگاه ارزش معاملات در مقایسه با کل snapshot دریافت‌شده."
          : definition.key === "relative_activity"
            ? "جایگاه حجم معاملات در مقایسه با کل snapshot دریافت‌شده."
            : definition.key === "daily_momentum"
              ? "تغییر محاسبه‌شده نسبت به قیمت روز قبل؛ جهت مثبت به معنی تضمین ادامه رشد نیست."
              : definition.key === "recent_trend"
                ? "تغییر قیمت بین دو نمونه آخر ثبت‌شده برای همین نماد."
                : definition.key === "range_risk"
                  ? "دامنه کمینه تا بیشینه روز نسبت به قیمت فعلی؛ فقط شاخص ساده نوسان."
                  : "سهم فیلدهای پایه موجود؛ کامل بودن داده به معنی تازه بودن آن نیست.";
      return { ...definition, score, explanation };
    });

    const available = components.filter((item) => item.score !== null);
    const totalWeight = available.reduce((sum, item) => sum + item.weight, 0);
    const weighted = totalWeight > 0
      ? available.reduce((sum, item) => sum + (item.score ?? 0) * item.weight, 0) / totalWeight
      : null;
    const coverage = Math.round(totalWeight * 100);
    const enough = available.length >= 3 && weighted !== null;
    const reasons = components
      .filter((item) => item.score !== null)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, 3)
      .map((item) => `${item.label}: ${Math.round(item.score ?? 0)} از ۱۰۰`);
    const limitations = [
      "امتیاز، اولویت بررسی نسبی در میان نمادهای انتخاب‌شده است؛ احتمال سود یا توصیه خرید نیست.",
      "timestamp منبع این snapshot تأیید مستقل نشده؛ زمان دریافت گوشی جای آن را نمی‌گیرد.",
      "رتبه نقدشوندگی و فعالیت فقط نسبت به همین snapshot و universe موجود است.",
      "تاریخچه پایش کوتاه و محدود به زمان‌های نمونه‌برداری برنامه است؛ جای کندل استاندارد را نمی‌گیرد.",
    ];
    if (history.length < 2) limitations.push("برای روند کوتاه‌مدت، حداقل دو نمونه تاریخی لازم است.");
    return {
      symbol: input.symbol,
      status: enough ? "ranked" : "insufficient",
      researchPriorityScore: enough ? Math.round((weighted ?? 0) * 10) / 10 : null,
      rank: null,
      confidence: enough && coverage >= 75 ? "limited" : enough ? "low" : "insufficient",
      evidenceCoveragePct: coverage,
      components,
      reasons: reasons.length ? reasons : ["شواهد کافی برای رتبه‌بندی وجود ندارد."],
      limitations,
      tradeAssessment: {
        status: "blocked",
        score: null,
        missing: readinessEvidence.missingEvidenceDomains ?? [],
        coverage: readinessEvidence.coverage,
        readiness,
      },
    };
  });

  items.sort((a, b) => {
    if (a.researchPriorityScore === null && b.researchPriorityScore !== null) return 1;
    if (a.researchPriorityScore !== null && b.researchPriorityScore === null) return -1;
    return (b.researchPriorityScore ?? -1) - (a.researchPriorityScore ?? -1);
  });
  let rank = 0;
  items.forEach((item) => { if (item.researchPriorityScore !== null) item.rank = ++rank; });
  return items;
}

export function buildOpportunityResearchReport(items: OpportunityResearchItem[], generatedAt = new Date().toISOString()): string {
  const lines = [
    "SADI TRADER AI | گزارش موتور ارزیابی فرصت",
    `زمان تهیه: ${generatedAt}`,
    `نمادهای بررسی‌شده: ${items.length}`,
    "توضیح: امتیازها اولویت بررسی نسبی هستند، نه سیگنال خرید/فروش یا پیش‌بینی سود.",
    "",
  ];
  items.forEach((item) => {
    lines.push(`${item.symbol} | ${item.researchPriorityScore === null ? "امتیاز ناموجود" : `امتیاز ${item.researchPriorityScore}/100 · رتبه ${item.rank}`}`);
    lines.push(`وضعیت: ${item.status} · اطمینان: ${item.confidence} · پوشش وزن مؤلفه‌ها: ${item.evidenceCoveragePct}%`);
    item.components.forEach((component) => {
      lines.push(`مؤلفه ${component.label}: ${component.score === null ? "ناموجود" : `${component.score}/100`} · وزن ${Math.round(component.weight * 100)}٪`);
      lines.push(`  ${component.explanation}`);
    });
    item.reasons.forEach((reason) => lines.push(`دلیل رتبه: ${reason}`));
    lines.push(`آمادگی بررسی: ${item.tradeAssessment.readiness.state}`);
    lines.push(`پوشش شواهد الزامی: ${item.tradeAssessment.coverage.available}/${item.tradeAssessment.coverage.required} · مفقود: ${item.tradeAssessment.coverage.missing} · قدیمی: ${item.tradeAssessment.coverage.stale} · نامعتبر: ${item.tradeAssessment.coverage.invalid} · متعارض: ${item.tradeAssessment.coverage.conflicting}`);
    item.tradeAssessment.readiness.blockers.forEach((blocker) => lines.push(`مانع آمادگی بررسی: ${blocker}`));
    item.tradeAssessment.missing.forEach((missing) => lines.push(`شاهد معاملاتی مفقود: ${missing}`));
    item.limitations.forEach((note) => lines.push(`محدودیت: ${note}`));
    lines.push(
      item.tradeAssessment.readiness.state === "eligible_for_review"
        ? "ارزیابی معامله: فقط بررسی کارشناسی مجاز است؛ امتیاز معاملاتی یا مجوز سفارش صادر نشده است."
        : "ارزیابی معامله: مسدود؛ شواهد کافی برای بررسی معتبر فراهم نیست.",
      "",
    );
  });
  lines.push("هیچ سفارش معاملاتی ثبت، ویرایش یا لغو نشده است.");
  return lines.join("\n");
}
