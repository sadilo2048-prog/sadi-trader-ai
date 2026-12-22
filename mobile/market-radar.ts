import type { MarketWatchNormalizedRow } from "./marketwatch";
import { calculateSymbolChange } from "./symbol-detail";

export type MarketAttentionMetric = "turnover" | "volume" | "tradeCount" | "absoluteDailyChange";
export type MarketAttentionItem = {
  row: MarketWatchNormalizedRow;
  score: number | null;
  rank: number | null;
  dailyChangePct: number | null;
  evidence: "provisional" | "insufficient";
  reasons: string[];
};

export type OpportunityEvidence = {
  freshness: "verified_recent" | "stale" | "unknown";
  hasIntradayCandles: boolean;
  hasOrderBook: boolean;
  spreadPct: number | null;
  liquidityScore: number | null;
  relativeVolumeScore: number | null;
  momentumScore: number | null;
  orderFlowScore: number | null;
  tradableRangeScore: number | null;
  marketContextScore: number | null;
};

export type OpportunityAssessment = {
  score: number | null;
  status: "assessable" | "blocked";
  missing: string[];
};

const ATTENTION_WEIGHTS: Record<MarketAttentionMetric, number> = {
  turnover: 0.4,
  volume: 0.25,
  tradeCount: 0.2,
  absoluteDailyChange: 0.15,
};

function percentileRank(value: number, values: number[]): number {
  if (values.length <= 1) return 0.5;
  const below = values.filter((candidate) => candidate < value).length;
  const equal = values.filter((candidate) => candidate === value).length;
  return (below + (equal - 1) / 2) / (values.length - 1);
}

function metricValue(row: MarketWatchNormalizedRow, metric: MarketAttentionMetric): number | null {
  if (metric === "absoluteDailyChange") {
    const change = calculateSymbolChange(row);
    return change === null ? null : Math.abs(change);
  }
  const value = metric === "turnover" ? row.turnover : metric === "volume" ? row.volume : row.tradeCount;
  return value !== null && Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * Cross-sectional market-attention ordering from the current snapshot only.
 * The compact TSETMC activity-field mapping is not independently verified,
 * so this score is provisional and must never be presented as a trade signal.
 */
export function rankMarketAttention(rows: MarketWatchNormalizedRow[]): MarketAttentionItem[] {
  const namedRows = rows.filter((row) => row.symbol.trim().length > 0);
  const metrics = (Object.keys(ATTENTION_WEIGHTS) as MarketAttentionMetric[]).map((metric) => {
    const values = namedRows
      .map((row) => metricValue(row, metric))
      .filter((value): value is number => value !== null);
    return { metric, values };
  });

  const ranked = namedRows.map((row) => {
    let weightedTotal = 0;
    let availableWeight = 0;
    const reasons: string[] = [];
    const dailyChangePct = calculateSymbolChange(row);

    metrics.forEach(({ metric, values }) => {
      const value = metricValue(row, metric);
      if (value === null || values.length === 0) return;
      const weight = ATTENTION_WEIGHTS[metric];
      weightedTotal += percentileRank(value, values) * weight;
      availableWeight += weight;
      if (value > 0 && percentileRank(value, values) >= 0.7) {
        reasons.push(
          metric === "turnover" ? "ارزش معاملات در بخش بالای فهرست" :
          metric === "volume" ? "حجم معاملات در بخش بالای فهرست" :
          metric === "tradeCount" ? "تعداد معاملات در بخش بالای فهرست" :
          "تغییر مطلق قیمت روزانه قابل‌توجه",
        );
      }
    });

    const availableMetrics = metrics.filter(({ metric }) => metricValue(row, metric) !== null).length;
    const score = availableMetrics >= 2 && availableWeight > 0
      ? Math.round((weightedTotal / availableWeight) * 100)
      : null;

    return {
      row,
      score,
      rank: null as number | null,
      dailyChangePct,
      evidence: score === null ? "insufficient" as const : "provisional" as const,
      reasons: reasons.length ? reasons : ["شواهد کافی برای توضیح فعالیت غیرعادی موجود نیست"],
    };
  });

  ranked.sort((a, b) => {
    if (a.score === null && b.score !== null) return 1;
    if (a.score !== null && b.score === null) return -1;
    if (a.score !== null && b.score !== null && a.score !== b.score) return b.score - a.score;
    return (b.row.turnover ?? -1) - (a.row.turnover ?? -1);
  });

  let position = 0;
  ranked.forEach((item) => {
    if (item.score !== null) item.rank = ++position;
  });
  return ranked;
}

/**
 * Opportunity scoring is intentionally fail-closed. All six components and
 * verified per-symbol freshness/order-book evidence are required.
 */
export function assessTradingOpportunity(evidence: OpportunityEvidence): OpportunityAssessment {
  const missing: string[] = [];
  if (evidence.freshness !== "verified_recent") missing.push("تازگی معتبر و اختصاصی نماد");
  if (!evidence.hasIntradayCandles) missing.push("تاریخچه کندل‌های درون‌روزی");
  if (!evidence.hasOrderBook) missing.push("دفتر سفارش معتبر");
  if (evidence.spreadPct === null || !Number.isFinite(evidence.spreadPct) || evidence.spreadPct < 0) {
    missing.push("فاصله معتبر خرید و فروش");
  }
  const components = [
    evidence.liquidityScore,
    evidence.relativeVolumeScore,
    evidence.momentumScore,
    evidence.orderFlowScore,
    evidence.tradableRangeScore,
    evidence.marketContextScore,
  ];
  if (components.some((value) => value === null || !Number.isFinite(value) || value < 0 || value > 100)) {
    missing.push("شش مؤلفه امتیازدهی معتبر");
  }
  if (missing.length) return { score: null, status: "blocked", missing };

  const [liquidity, relativeVolume, momentum, orderFlow, tradableRange, marketContext] =
    components as number[];
  const score = liquidity * 0.25 + relativeVolume * 0.2 + momentum * 0.2 +
    orderFlow * 0.15 + tradableRange * 0.1 + marketContext * 0.1;
  return { score: Math.round(score * 10) / 10, status: "assessable", missing: [] };
}

export function filterMarketAttention(
  items: MarketAttentionItem[],
  filter: "all" | "active" | "gainers" | "losers" | "inactive",
): MarketAttentionItem[] {
  return items.filter(({ row, dailyChangePct }) => {
    if (filter === "active") return row.hasPositiveActivity;
    if (filter === "inactive") return row.activityStatus !== "positive";
    if (filter === "gainers") return dailyChangePct !== null && dailyChangePct > 0;
    if (filter === "losers") return dailyChangePct !== null && dailyChangePct < 0;
    return true;
  });
}
