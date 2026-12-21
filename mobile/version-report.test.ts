import { runVersionSelfChecks, formatVersionReport } from "./version-report";
import type { BuildInfo } from "./build-info.generated";
function assert(condition: boolean, message: string): void { if (!condition) throw new Error(message); }
const build: BuildInfo = {
  version: "0.5.0", versionCode: 17, commit: "a".repeat(40), runId: "12345", runAttempt: "1",
  branch: "prototype/dashboard-watchlist", builtAt: "2026-12-21T12:00:00.000Z", ciChecks: "passed", features: ["symbol detail", "version report"],
};
const checks = runVersionSelfChecks("0.5.0", build);
assert(checks.length === 7, "All seven release checks should be present");
assert(checks.every((item) => item.status === "passed"), "Valid build metadata and feature helpers should pass");
assert(runVersionSelfChecks("0.4.0", build).some((item) => item.id === "version" && item.status === "failed"), "Mismatched app version must fail");
assert(runVersionSelfChecks("0.5.0", { ...build, commit: "not-embedded" }).some((item) => item.id === "identity" && item.status === "failed"), "Missing commit identity must fail");
assert(runVersionSelfChecks("0.5.0", { ...build, ciChecks: "not-run" }).some((item) => item.id === "ci" && item.status === "failed"), "Unverified CI must fail");
assert(formatVersionReport("0.5.0", build, checks).includes("symbol detail"), "Report should list the release features");
console.log("Version report tests passed");
