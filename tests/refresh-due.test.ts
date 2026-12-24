import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { failureText, isRefreshDue } from "../tools/check-refresh-due.ts";
import type { WorkflowRun } from "../tools/check-refresh-due.ts";

const NOW = new Date("2027-01-20T05:17:00Z");
const TOOL = path.resolve(import.meta.dirname, "../tools/check-refresh-due.ts");
const FOLDER = fs.mkdtempSync(path.join(os.tmpdir(), "refresh-due-"));

after(function removeTemporaryFolder() {
  fs.rmSync(FOLDER, { recursive: true, force: true });
});

function lastRun(fields: Partial<WorkflowRun>): WorkflowRun {
  return Object.assign({ name: "Refresh game data", status: "completed", conclusion: "success", created_at: "2027-01-10T05:17:00Z", html_url: "https://github.test/runs/7" }, fields);
}

test("a refresh is due 15 days after the last one, or as soon as the addon is out of date", function refreshIsDue() {
  assert.equal(isRefreshDue(lastRun({}), false, NOW), false);
  assert.equal(isRefreshDue(lastRun({ created_at: "2027-01-05T05:17:00Z" }), false, NOW), true);
  assert.equal(isRefreshDue(lastRun({}), true, NOW), true);
});

test("no refresh starts while one runs or after one that failed, which would upload the addon a second time", function refreshWaits() {
  const old = "2027-01-01T05:17:00Z";
  assert.equal(isRefreshDue(lastRun({ status: "in_progress", conclusion: null, created_at: old }), true, NOW), false);
  assert.equal(isRefreshDue(lastRun({ conclusion: "failure", created_at: old }), true, NOW), false);
});

test("a last run that failed or was cut off is reported with its link", function reportsFailures() {
  assert.match(failureText(lastRun({ conclusion: "failure" })) || "", /^Refresh game data ended as failure: https:\/\/github\.test\/runs\/7\./);
  assert.match(failureText(lastRun({ name: "Publish planner", conclusion: "cancelled" })) || "", /^Publish planner ended as cancelled/);
  assert.equal(failureText(lastRun({})), null);
  assert.equal(failureText(lastRun({ status: "queued", conclusion: null })), null);
});

function dailyCheck(refresh: WorkflowRun, deploy: WorkflowRun, gameVersion: string): { status: number | null; text: string; output: string } {
  const answers = { "data-refresh.yml": { workflow_runs: [refresh] }, "pages.yml": { workflow_runs: [deploy] }, "api/builds": { wowf: [{ version: gameVersion }] } };
  const fakeFetch = "const answers = Object.entries(" + JSON.stringify(answers) + "); globalThis.fetch = async function answer(url) { return Response.json(answers.find(function isAsked(entry) { return url.includes(entry[0]); })[1]); };";
  const outputFile = path.join(FOLDER, "output.txt");
  fs.writeFileSync(outputFile, "");
  const check = spawnSync(process.execPath, ["--import", "data:text/javascript," + encodeURIComponent(fakeFetch), TOOL], { env: { ...process.env, GITHUB_OUTPUT: outputFile }, encoding: "utf8" });
  return { status: check.status, text: check.stdout, output: fs.readFileSync(outputFile, "utf8") };
}

test("the daily check starts a refresh for a new game version, but fails and starts nothing after a failed deploy", function checksEveryDay() {
  const fresh = lastRun({ created_at: new Date().toISOString() });
  const patchDay = dailyCheck(fresh, lastRun({}), "99.0.0.1");
  assert.deepEqual([patchDay.status, patchDay.output], [0, "due=true\n"]);
  const failedDeploy = dailyCheck(fresh, lastRun({ name: "Publish planner", conclusion: "failure" }), "99.0.0.1");
  assert.deepEqual([failedDeploy.status, failedDeploy.output], [1, ""]);
  assert.match(failedDeploy.text, /^::error::Publish planner ended as failure/);
});
