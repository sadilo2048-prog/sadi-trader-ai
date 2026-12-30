export type SourceTimestampStatus = "recent" | "stale" | "future" | "missing" | "invalid";

export type SourceTimestampAssessment = {
  status: SourceTimestampStatus;
  sourceTimestamp: string | null;
  ageSeconds: number | null;
  receivedAtUtc: string;
};

function validIsoTimestamp(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return null;
  // Require an explicit timezone; local-device parsing is not source evidence.
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(value.trim())) return null;
  return time;
}

export function assessSourceTimestamp(
  value: unknown,
  receivedAtMs: number,
  maxAgeSeconds = 15 * 60,
): SourceTimestampAssessment {
  const receivedAtUtc = new Date(receivedAtMs).toISOString();
  if (value === null || value === undefined || value === "") {
    return { status: "missing", sourceTimestamp: null, ageSeconds: null, receivedAtUtc };
  }
  const sourceMs = validIsoTimestamp(value);
  if (sourceMs === null) {
    return { status: "invalid", sourceTimestamp: String(value), ageSeconds: null, receivedAtUtc };
  }
  const ageSeconds = Math.floor((receivedAtMs - sourceMs) / 1000);
  if (ageSeconds < -120) return { status: "future", sourceTimestamp: new Date(sourceMs).toISOString(), ageSeconds, receivedAtUtc };
  return {
    status: ageSeconds > maxAgeSeconds ? "stale" : "recent",
    sourceTimestamp: new Date(sourceMs).toISOString(),
    ageSeconds,
    receivedAtUtc,
  };
}

export type CrossSourceComparison = {
  status: "comparable" | "time_unverified" | "identity_unverified" | "missing_values";
  difference: number | null;
  differencePercent: number | null;
  reason: string;
};

/** Numeric differences are not conflicts unless instrument identity and both source times are verified. */
export function compareSourceValues(input: {
  primaryValue: number | null;
  secondaryValue: number | null;
  primaryTimestamp: SourceTimestampAssessment;
  secondaryTimestamp: SourceTimestampAssessment;
  instrumentIdentityVerified: boolean;
}): CrossSourceComparison {
  if (!input.instrumentIdentityVerified) {
    return { status: "identity_unverified", difference: null, differencePercent: null, reason: "هویت ابزار بین دو منبع تأیید نشده است." };
  }
  if (input.primaryValue === null || input.secondaryValue === null ||
      !Number.isFinite(input.primaryValue) || !Number.isFinite(input.secondaryValue)) {
    return { status: "missing_values", difference: null, differencePercent: null, reason: "یکی از مقادیر معتبر نیست یا موجود نیست." };
  }
  if (input.primaryTimestamp.status !== "recent" || input.secondaryTimestamp.status !== "recent") {
    return { status: "time_unverified", difference: input.primaryValue - input.secondaryValue, differencePercent: null, reason: "زمان هر دو منبع هم‌زمان و معتبر نیست؛ اختلاف فقط مشاهده‌ای است." };
  }
  const difference = input.primaryValue - input.secondaryValue;
  const denominator = Math.abs(input.secondaryValue);
  return {
    status: "comparable",
    difference,
    differencePercent: denominator > 0 ? Number((difference / denominator * 100).toFixed(4)) : null,
    reason: "هویت ابزار و تازگی هر دو snapshot تأیید شده‌اند؛ مقایسه عددی مجاز است.",
  };
}

export function assessWatchlistCoverage<T>(
  symbols: string[],
  rows: T[],
  getSymbol: (row: T) => string,
  normalize: (symbol: string) => string,
): Array<{ symbol: string; status: "found" | "missing" }> {
  const available = new Set(rows.map((row) => normalize(getSymbol(row))).filter(Boolean));
  return symbols.map((symbol) => ({
    symbol,
    status: available.has(normalize(symbol)) ? "found" : "missing",
  }));
}

export function assessInferenceCompletion(input: {
  status: string;
  startedAt: string | null;
  nowMs: number;
  timeoutMs?: number;
}): { status: "idle" | "running" | "completed" | "stalled" | "invalid"; elapsedMs: number | null } {
  if (input.status === "completed") return { status: "completed", elapsedMs: null };
  if (input.status !== "running") return { status: "idle", elapsedMs: null };
  const started = input.startedAt ? Date.parse(input.startedAt) : NaN;
  if (!Number.isFinite(started)) return { status: "invalid", elapsedMs: null };
  const elapsedMs = Math.max(0, input.nowMs - started);
  return {
    status: elapsedMs > (input.timeoutMs ?? 120_000) ? "stalled" : "running",
    elapsedMs,
  };
}
