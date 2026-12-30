import {
  assessInferenceCompletion,
  assessSourceTimestamp,
  assessWatchlistCoverage,
  compareSourceValues,
} from "./freshness-validation";

const now = Date.parse("2026-12-30T06:11:22.000Z");
const received = assessSourceTimestamp(null, now);
const current = assessSourceTimestamp("2026-12-30T06:10:00.000Z", now);
const stale = assessSourceTimestamp("2026-12-30T05:00:00.000Z", now);
const future = assessSourceTimestamp("2026-12-30T06:20:00.000Z", now);
const invalid = assessSourceTimestamp("2026-12-30 09:30:00", now);
const identitySafe = compareSourceValues({
  primaryValue: 12720, secondaryValue: 12810,
  primaryTimestamp: current, secondaryTimestamp: current,
  instrumentIdentityVerified: true,
});
const timeBlocked = compareSourceValues({
  primaryValue: 12720, secondaryValue: 12810,
  primaryTimestamp: received, secondaryTimestamp: current,
  instrumentIdentityVerified: true,
});
const coverage = assessWatchlistCoverage(["پترول", "مپنا"], [{ symbol: "پترول" }], (row) => row.symbol, (value) => value);
const stalled = assessInferenceCompletion({ status: "running", startedAt: "2026-12-30T06:09:00.000Z", nowMs: now });

const checks = [
  ["missing timestamp is not inferred from receive time", received.status === "missing"],
  ["explicit timezone timestamp is recent", current.status === "recent"],
  ["old timestamp is stale", stale.status === "stale"],
  ["future timestamp is rejected", future.status === "future"],
  ["timestamp without timezone is invalid", invalid.status === "invalid"],
  ["matching identity and recent source times allow comparison", identitySafe.status === "comparable" && identitySafe.difference === -90],
  ["unverified source time blocks conflict classification", timeBlocked.status === "time_unverified"],
  ["missing watchlist symbol remains explicitly missing", coverage[1]?.status === "missing"],
  ["long-running inference is classified as stalled", stalled.status === "stalled"],
];

const failures = checks.filter(([, passed]) => !passed);
if (failures.length) throw new Error(failures.map(([name]) => String(name)).join("\n"));
console.log(`freshness-validation: ${checks.length}/${checks.length} passed`);
