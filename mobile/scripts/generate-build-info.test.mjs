import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

function gitValue(args) {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

const generated = readFileSync(new URL("../build-info.generated.ts", import.meta.url), "utf8");
const match = generated.match(/export const BUILD_INFO: BuildInfo = (\{[\s\S]*\});\s*$/);
if (!match) throw new Error("Generated build identity is missing or malformed");
const info = JSON.parse(match[1]);
const expectedCommit = gitValue(["rev-parse", "HEAD"]) || process.env.SOURCE_GIT_SHA || "local-build";
const expectedBranch = process.env.SOURCE_GIT_BRANCH || gitValue(["branch", "--show-current"]) || process.env.GITHUB_HEAD_REF || "local";
if (info.commit !== expectedCommit) throw new Error("Build commit mismatch: expected " + expectedCommit + ", got " + info.commit);
if (info.branch !== expectedBranch) throw new Error("Build branch mismatch: expected " + expectedBranch + ", got " + info.branch);
console.log("Build identity verified: " + info.branch + " @ " + info.commit);
