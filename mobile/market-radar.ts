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

function lowerBound(values: number[], target: number): number {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (values[middle] < target) low = middle + 1;
    else high = middle;
  }
  return low;
}

function upperBound(values: number[], target: number): number {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (values[middle] <= target) low = middle + 1;
    else high = middle;
  }
  return low;
}

function percentileRankSorted(value: number, sortedValues: number[]): number {
  if (sortedValues.length <= 1) return 0.5;
  const below = lowerBound(sortedValues, value);
  const equal = upperBound(sortedValues, value) - below;
  return (below + (equal - 1) / 2) / (sortedValues.length - 1);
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
  const preparedRows = namedRows.map((row) => {
    const dailyChangePct = calculateSymbolChange(row);
    return {
      row,
      dailyChangePct,
      metricValues: {
        turnover: row.turnover !== null && Number.isFinite(row.turnover) && row.turnover >= 0 ? row.turnover : null,
        volume: row.volume !== null && Number.isFinite(row.volume) && row.volume >= 0 ? row.volume : null,
        tradeCount: row.tradeCount !== null && Number.isFinite(row.tradeCount) && row.tradeCount >= 0 ? row.tradeCount : null,
        absoluteDailyChange: dailyChangePct === null ? null : Math.abs(dailyChangePct),
      } satisfies Record<MarketAttentionMetric, number | null>,
    };
  });

  const metrics = (Object.keys(ATTENTION_WEIGHTS) as MarketAttentionMetric[]).map((metric) => ({
    metric,
    values: preparedRows
      .map((entry) => entry.metricValues[metric])
      .filter((value): value is number => value !== null)
      .sort((a, b) => a - b),
  }));

  const ranked = preparedRows.map(({ row, dailyChangePct, metricValues }) => {
    let weightedTotal = 0;
    let availableWeight = 0;
    let availableMetrics = 0;
    const reasons: string[] = [];

    metrics.forEach(({ metric, values }) => {
      const value = metricValues[metric];
      if (value === null || values.length === 0) return;
      availableMetrics += 1;
      const percentile = percentileRankSorted(value, values);
      const weight = ATTENTION_WEIGHTS[metric];
      weightedTotal += percentile * weight;
      availableWeight += weight;
      if (value > 0 && percentile >= 0.7) {
        reasons.push(
          metric === "turnover" ? "ارزش معاملات در بخش بالای فهرست" :
          metric === "volume" ? "حجم معاملات در بخش بالای فهرست" :
          metric === "tradeCount" ? "تعداد معاملات در بخش بالای فهرست" :
          "تغییر مطلق قیمت روزانه قابل‌توجه",
        );
      }
    });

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
