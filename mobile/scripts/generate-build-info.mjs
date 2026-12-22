import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

function gitValue(args) {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

const app = JSON.parse(readFileSync(new URL("../app.json", import.meta.url), "utf8"));
const notes = JSON.parse(readFileSync(new URL("../release-notes.json", import.meta.url), "utf8"));
if (app.expo.version !== notes.version) throw new Error("app.json version must match release-notes.json version");

const sourceCommit = gitValue(["rev-parse", "HEAD"]);
const sourceBranch = process.env.SOURCE_GIT_BRANCH || gitValue(["branch", "--show-current"]) || process.env.GITHUB_HEAD_REF || "local";
const values = {
  version: app.expo.version,
  versionCode: app.expo.android.versionCode,
  commit: sourceCommit || process.env.SOURCE_GIT_SHA || "local-build",
  runId: process.env.GITHUB_RUN_ID || "local",
  runAttempt: process.env.GITHUB_RUN_ATTEMPT || "1",
  branch: sourceBranch,
  builtAt: new Date().toISOString(),
  ciChecks: process.env.CI_CHECKS_STATUS === "passed" ? "passed" : "not-run",
  features: notes.features,
};
const source =
  "export type BuildInfo = { version: string; versionCode: number; commit: string; runId: string; runAttempt: string; branch: string; builtAt: string; ciChecks: \"passed\" | \"not-run\" | \"failed\"; features: string[]; };\\n" +
  "export const BUILD_INFO: BuildInfo = " + JSON.stringify(values, null, 2) + ";\\n";
writeFileSync(new URL("../build-info.generated.ts", import.meta.url), source);
console.log("Embedded source identity: " + values.version + " (" + values.versionCode + ") / " + values.branch + " @ " + values.commit + " / run " + values.runId + " / CI " + values.ciChecks);
