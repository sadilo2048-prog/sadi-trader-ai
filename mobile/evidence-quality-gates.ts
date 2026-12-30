export type EvidenceFreshnessState =
  | "live_verified"
  | "recent_unverified"
  | "last_session"
  | "stale"
  | "invalid"
  | "conflicting"
  | "unavailable";

export type TradeReadinessState =
  | "eligible_for_review"
  | "blocked_by_freshness"
  | "blocked_by_coverage"
  | "blocked_by_conflict"
  | "not_evaluable";

export type MarketSessionEvidence = {
  /** True only when the exchange session is confirmed open by an independent, validated source. */
  confirmedOpen: boolean;
  /** True only when the exchange session is confirmed closed by an independent, validated source. */
  confirmedClosed: boolean;
};

export type FreshnessAssessment = {
  state: EvidenceFreshnessState;
  sourceTimestamp: string | null;
  ageSeconds: number | null;
  reason: string;
};

export type ReadinessAssessment = {
  state: TradeReadinessState;
  blockers: string[];
};

/**
 * Parses a full ISO timestamp with an explicit timezone. Date-only and timezone-free
 * values are rejected because they cannot safely establish an event instant.
 */
export function parseExplicitTimestamp(value: string | null | undefined): number | null {
  if (!value || typeof value !== "string") return null;
  const normalized = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(normalized)) return null;
  const timestamp = Date.parse(normalized);
  if (!Number.isFinite(timestamp)) return null;
  const datePart = normalized.slice(0, 10);
  const [year, month, day] = datePart.split("-").map(Number);
  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day) return null;
  return timestamp;
}

export function assessEvidenceFreshness(
  sourceTimestamp: string | null,
  nowMs: number,
  session: MarketSessionEvidence,
  maxAgeSeconds = 15 * 60,
): FreshnessAssessment {
  if (!Number.isFinite(nowMs)) {
    return { state: "invalid", sourceTimestamp, ageSeconds: null, reason: "زمان مرجع ارزیابی نامعتبر است." };
  }
  if (!sourceTimestamp) {
    return { state: "unavailable", sourceTimestamp: null, ageSeconds: null, reason: "زمان اختصاصی منبع برای این نماد موجود نیست." };
  }
  const sourceMs = parseExplicitTimestamp(sourceTimestamp);
  if (sourceMs === null) {
    return { state: "invalid", sourceTimestamp, ageSeconds: null, reason: "زمان منبع کامل، معتبر یا دارای منطقه زمانی صریح نیست." };
  }
  const ageSeconds = Math.floor((nowMs - sourceMs) / 1000);
  if (ageSeconds < -120) {
    return { state: "invalid", sourceTimestamp, ageSeconds, reason: "زمان منبع در آینده قرار دارد." };
  }
  if (session.confirmedClosed && ageSeconds >= 0 && ageSeconds <= 4 * 24 * 60 * 60) {
    return { state: "last_session", sourceTimestamp, ageSeconds, reason: "بازار بسته است؛ داده فقط برای آخرین جلسه قابل بررسی است." };
  }
  if (session.confirmedOpen && ageSeconds >= 0 && ageSeconds <= maxAgeSeconds) {
    return { state: "live_verified", sourceTimestamp, ageSeconds, reason: "زمان اختصاصی نماد معتبر، تازه و جلسه بازار مستقلاً باز تأیید شده است." };
  }
  if (ageSeconds >= 0 && ageSeconds <= maxAgeSeconds) {
    return { state: "recent_unverified", sourceTimestamp, ageSeconds, reason: "زمان منبع تازه است، اما باز بودن جلسه بازار مستقلاً تأیید نشده است." };
  }
  return { state: "stale", sourceTimestamp, ageSeconds, reason: "زمان منبع از آستانه تازگی عبور کرده است." };
}

export type EvidenceCoverage = {
  required: number;
  available: number;
  missing: number;
  stale: number;
  invalid: number;
  conflicting: number;
};

export function assessTradeReadiness(input: {
  freshness: EvidenceFreshnessState;
  coverage: EvidenceCoverage;
  identityUnique: boolean;
  conflictsResolved: boolean;
}): ReadinessAssessment {
  const blockers: string[] = [];
  if (!input.identityUnique) {
    blockers.push("هویت نماد یکتا و بدون ابهام نیست.");
    return { state: "not_evaluable", blockers };
  }

  const hasConflict = !input.conflictsResolved || input.coverage.conflicting > 0 || input.freshness === "conflicting";
  const freshnessReady = input.freshness === "live_verified" || input.freshness === "last_session";
  const coverageReady = input.coverage.required > 0 &&
    input.coverage.available >= input.coverage.required &&
    input.coverage.missing === 0 &&
    input.coverage.stale === 0 &&
    input.coverage.invalid === 0;

  if (hasConflict) blockers.push("شواهد متعارض هنوز حل‌وفصل نشده‌اند.");
  if (!freshnessReady) blockers.push("تازگی داده برای ارزیابی معتبر کافی نیست.");
  if (!coverageReady) blockers.push("پوشش شواهد الزامی کامل و معتبر نیست.");

  if (hasConflict) return { state: "blocked_by_conflict", blockers };
  if (!freshnessReady) return { state: "blocked_by_freshness", blockers };
  if (!coverageReady) return { state: "blocked_by_coverage", blockers };

  return {
    state: "eligible_for_review",
    blockers: input.freshness === "last_session" ? ["این وضعیت فقط برای بررسی آخرین جلسه است؛ سیگنال زنده مجاز نیست."] : [],
  };
}

/** Formats separate discovery-priority and evidence-readiness fields without blending them. */
export function formatResearchAndReadiness(
  researchPriorityScore: number | null,
  readiness: ReadinessAssessment,
): { researchPriority: string; readiness: TradeReadinessState; blockers: string[] } {
  return {
    researchPriority: researchPriorityScore === null
      ? "not_evaluable"
      : `relative_review_priority:${Math.max(0, Math.min(100, researchPriorityScore))}/100`,
    readiness: readiness.state,
    blockers: [...readiness.blockers],
  };
}
