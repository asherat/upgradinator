import { isAddonOutOfDate } from "./check-addon-interface.ts";
import { reportOutput } from "./github-output.ts";

const REFRESH_DAYS = 15;
const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;

export interface WorkflowRun {
  name: string;
  status: string;
  conclusion: string | null;
  created_at: string;
  html_url: string;
}

export function failureText(lastRun: WorkflowRun): string | null {
  if (lastRun.status !== "completed" || lastRun.conclusion === "success") {
    return null;
  }
  return lastRun.name + " ended as " + lastRun.conclusion + ": " + lastRun.html_url + ". Game data in docs/development.md says how to repair it. No refresh starts by itself until a run of it succeeds.";
}

export function isRefreshDue(lastRefresh: WorkflowRun, addonOutOfDate: boolean, now: Date): boolean {
  const days = (now.getTime() - Date.parse(lastRefresh.created_at)) / DAY_MILLISECONDS;
  return lastRefresh.conclusion === "success" && (addonOutOfDate || days >= REFRESH_DAYS);
}

async function lastRunOf(workflow: string): Promise<WorkflowRun> {
  const url = "https://api.github.com/repos/" + process.env.GITHUB_REPOSITORY + "/actions/workflows/" + workflow + "/runs?per_page=1";
  const response = await fetch(url, { headers: { Authorization: "Bearer " + process.env.GH_TOKEN } });
  if (!response.ok) {
    throw new Error("GitHub answered " + response.status + ": " + url);
  }
  return (await response.json()).workflow_runs[0];
}

async function isAddonKnownOutOfDate(): Promise<boolean> {
  try {
    return await isAddonOutOfDate();
  } catch (error) {
    console.log("::warning::Couldn't compare the addon with Forever's version: " + (error as Error).message);
    return false;
  }
}

async function main(): Promise<void> {
  const lastRefresh = await lastRunOf("data-refresh.yml");
  const failures = [lastRefresh, await lastRunOf("pages.yml")].map(failureText).filter(Boolean);
  for (const failure of failures) {
    console.log("::error::" + failure);
  }
  if (failures.length > 0) {
    process.exitCode = 1;
    return;
  }
  const due = isRefreshDue(lastRefresh, await isAddonKnownOutOfDate(), new Date());
  console.log("The last refresh started " + lastRefresh.created_at + " (" + (lastRefresh.conclusion ?? lastRefresh.status) + "). Due: " + due + ".");
  reportOutput(["due=" + due]);
}

if (import.meta.main) {
  main();
}
