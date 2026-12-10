import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import type { ItemScan } from "../web/src/types.ts";
import { isLuaTable, parseLuaValue } from "../web/src/lua.ts";
import { ROOT, latestBuild } from "./wago.ts";
import { publicData } from "./public-data.ts";
import { reportOutput } from "./github-output.ts";

const SCAN_FILE = "web/public/data/item-scan.js";
const SCAN_LIST_FILE = "addons/ForeverPlannerScanner/ScanList.lua";
const BODY_END = "END_OF_REMINDER";
const RESCAN_STEPS = "Copy `addons/ForeverPlannerScanner` to the game's AddOns folder, type `/fpscan` in game, `/reload` once it's done, then run `node tools/check-item-scan.ts \"<WoW folder>\"` and release the new `item-scan.js`. The next data refresh closes this issue.";

export function scanListIds(text: string): number[] {
  const saved = parseLuaValue(text.slice(text.indexOf("=") + 1));
  if (!isLuaTable(saved) || !isLuaTable(saved.items)) {
    throw new Error("The scan list has no items table.");
  }
  return Object.values(saved.items).map(Number);
}

function unscannedText(count: number): string {
  if (count === 1) {
    return "1 item in the scan list wasn't in the last scan.";
  }
  return count + " items in the scan list weren't in the last scan.";
}

function buildNumberOf(version: string): number {
  return Number(version.slice(version.lastIndexOf(".") + 1));
}

export function rescanReasons(scan: ItemScan, newestBuild: string, scannedIds: number[], listedIds: number[]): string[] {
  const reasons: string[] = [];
  const scanBuild = scan.gameVersion + "." + scan.gameBuild;
  if (buildNumberOf(newestBuild) > Number(scan.gameBuild)) {
    reasons.push("Forever is now " + newestBuild + "; the last scan was on " + scanBuild + ".");
  }
  const scanned = new Set(scannedIds);
  const unscanned = listedIds.filter(function isUnscanned(itemId) {
    return !scanned.has(itemId);
  }).length;
  if (unscanned > 0) {
    reasons.push(unscannedText(unscanned));
  }
  return reasons;
}

function bulletOf(reason: string): string {
  return "- " + reason;
}

export function reminderText(reasons: string[]): string {
  return ["The hidden-item scan is out of date:", ""].concat(reasons.map(bulletOf), ["", RESCAN_STEPS]).join("\n");
}

function git(args: string[]): string {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });
}

function scannedListText(): string {
  if (git(["rev-parse", "--is-shallow-repository"]).trim() === "true") {
    throw new Error("This check needs the whole git history (actions/checkout with fetch-depth: 0).");
  }
  const commit = git(["log", "-1", "--format=%H", "--", SCAN_FILE]).trim();
  if (commit === "") {
    throw new Error("No commit has " + SCAN_FILE + ".");
  }
  return git(["show", commit + ":" + SCAN_LIST_FILE]);
}

function lastScan(): ItemScan {
  const scan = publicData("item-scan.js", "FOREVER_ITEM_SCAN");
  if (scan === undefined) {
    throw new Error("item-scan.js holds no scan.");
  }
  return scan;
}

async function main(): Promise<void> {
  const newestBuild = await latestBuild();
  const listed = scanListIds(fs.readFileSync(path.join(ROOT, SCAN_LIST_FILE), "utf8"));
  const reasons = rescanReasons(lastScan(), newestBuild, scanListIds(scannedListText()), listed);
  if (reasons.length === 0) {
    console.log("The item scan is current: Forever " + newestBuild + ", every listed item scanned.");
    reportOutput(["due=false"]);
    return;
  }
  console.log(reasons.join("\n"));
  reportOutput(["due=true", "reminder<<" + BODY_END, reminderText(reasons), BODY_END]);
}

if (import.meta.main) {
  main().catch(function report(error) {
    console.log("::error::Couldn't check the item scan: " + error.message);
    process.exitCode = 1;
  });
}
