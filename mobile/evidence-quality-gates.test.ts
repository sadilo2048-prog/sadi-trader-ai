import {
  assessEvidenceFreshness,
  assessTradeReadiness,
  formatResearchAndReadiness,
  parseExplicitTimestamp,
} from "./evidence-quality-gates";

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const now = Date.parse("2026-12-30T10:00:00.000Z");
const recent = "2026-12-30T09:55:00+00:00";
assert(parseExplicitTimestamp(recent) === Date.parse(recent), "explicit timezone timestamps must parse");
assert(parseExplicitTimestamp("2026-12-30") === null, "date-only values must not parse as instants");
assert(parseExplicitTimestamp("2026-12-30T09:55:00") === null, "timezone-free timestamps must be rejected");
assert(parseExplicitTimestamp("2026-02-30T09:55:00Z") === null, "invalid calendar dates must be rejected");

const live = assessEvidenceFreshness(recent, now, { confirmedOpen: true, confirmedClosed: false });
assert(live.state === "live_verified", "fresh symbol timestamp plus independently confirmed open session may be live verified");
const noSession = assessEvidenceFreshness(recent, now, { confirmedOpen: false, confirmedClosed: false });
assert(noSession.state === "recent_unverified", "fresh timestamp without independent session confirmation must not be live");
const closed = assessEvidenceFreshness(recent, now, { confirmedOpen: false, confirmedClosed: true });
assert(closed.state === "last_session", "closed market must be labeled last-session data");
const veryOldClosed = assessEvidenceFreshness("2026-12-20T08:00:00Z", now, { confirmedOpen: false, confirmedClosed: true });
assert(veryOldClosed.state === "stale", "a closed market must not make an old quote look like the last session");
const stale = assessEvidenceFreshness("2026-12-29T08:00:00Z", now, { confirmedOpen: true, confirmedClosed: false });
assert(stale.state === "stale", "old source timestamp must be stale");
const future = assessEvidenceFreshness("2026-12-30T11:00:00Z", now, { confirmedOpen: true, confirmedClosed: false });
assert(future.state === "invalid", "future source timestamps must be invalid");
const missing = assessEvidenceFreshness(null, now, { confirmedOpen: true, confirmedClosed: false });
assert(missing.state === "unavailable", "missing source timestamp must remain unavailable");

const completeCoverage = { required: 4, available: 4, missing: 0, stale: 0, invalid: 0, conflicting: 0 };
const highPriorityButStale = assessTradeReadiness({
  freshness: "stale", coverage: completeCoverage, identityUnique: true, conflictsResolved: true,
});
assert(highPriorityButStale.state === "blocked_by_freshness", "high research rank cannot bypass stale evidence");
const missingCoverage = assessTradeReadiness({
  freshness: "live_verified",
  coverage: { ...completeCoverage, available: 3, missing: 1 },
  identityUnique: true,
  conflictsResolved: true,
});
assert(missingCoverage.state === "blocked_by_coverage", "missing required domains must block readiness");
const conflict = assessTradeReadiness({
  freshness: "live_verified",
  coverage: { ...completeCoverage, conflicting: 1 },
  identityUnique: true,
  conflictsResolved: false,
});
assert(conflict.state === "blocked_by_conflict", "unresolved conflicts must block readiness");
const ambiguous = assessTradeReadiness({
  freshness: "live_verified", coverage: completeCoverage, identityUnique: false, conflictsResolved: true,
});
assert(ambiguous.state === "not_evaluable", "ambiguous symbol identity must be not evaluable");
const separated = formatResearchAndReadiness(90.6, highPriorityButStale);
assert(separated.researchPriority.includes("90.6") && separated.readiness === "blocked_by_freshness",
  "research priority and readiness must remain separate fields");

console.log("Evidence quality gate tests passed");
