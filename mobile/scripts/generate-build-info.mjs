import { readFileSync, writeFileSync } from "node:fs";

const app = JSON.parse(readFileSync(new URL("../app.json", import.meta.url), "utf8"));
const notes = JSON.parse(readFileSync(new URL("../release-notes.json", import.meta.url), "utf8"));
if (app.expo.version !== notes.version) throw new Error("app.json version must match release-notes.json version");
const values = {
  version: app.expo.version,
  versionCode: app.expo.android.versionCode,
  commit: process.env.GITHUB_SHA || "local-build",
  runId: process.env.GITHUB_RUN_ID || "local",
  runAttempt: process.env.GITHUB_RUN_ATTEMPT || "1",
  branch: process.env.GITHUB_REF_NAME || "local",
  builtAt: new Date().toISOString(),
  ciChecks: process.env.CI_CHECKS_STATUS === "passed" ? "passed" : "not-run",
  features: notes.features,
};
const source = `export type BuildInfo = { version: string; versionCode: number; commit: string; runId: string; runAttempt: string; branch: string; builtAt: string; ciChecks: "passed" | "not-run" | "failed"; features: string[]; };\nexport const BUILD_INFO: BuildInfo = ${JSON.stringify(values, null, 2)};\n`;
writeFileSync(new URL("../build-info.generated.ts", import.meta.url), source);
console.log(`Embedded build identity: ${values.version} (${values.versionCode}) / ${values.commit} / run ${values.runId} / CI ${values.ciChecks}`);
