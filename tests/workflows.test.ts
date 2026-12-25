import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const WORKFLOWS = path.resolve(import.meta.dirname, "../.github/workflows");

test("every workflow job has a time limit, since GitHub's own is six hours", function jobsHaveTimeLimits() {
  for (const fileName of fs.readdirSync(WORKFLOWS)) {
    const text = fs.readFileSync(path.join(WORKFLOWS, fileName), "utf8");
    const jobs = text.match(/^ {4}runs-on: /gm) || [];
    const limits = text.match(/^ {4}timeout-minutes: \d+/gm) || [];
    assert.ok(jobs.length > 0, fileName);
    assert.equal(limits.length, jobs.length, fileName);
  }
});
