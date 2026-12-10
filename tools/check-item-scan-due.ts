import fs from "node:fs";
import type { ItemScan } from "../web/src/types.ts";
import { latestBuild } from "./wago.ts";
import { publicData } from "./public-data.ts";
import { scannedItemIds } from "./build-scan-list.ts";
import { ITEM_SCAN_FILE, SCANNED_ITEMS_FILE } from "./check-item-scan.ts";
import { reportOutput } from "./github-output.ts";

const BODY_END = "END_OF_REMINDER";
const RESCAN_STEPS = "Copy `addons/ForeverPlannerScanner` to the game's AddOns folder, type `/fpscan` in game, `/reload` once it's done, then run `node tools/check-item-scan.ts \"<WoW folder>\"` and release what it writes. The next data refresh closes this issue.";

function buildNumberOf(version: string): number {
  return Number(version.slice(version.lastIndexOf(".") + 1));
}

export function rescanReasons(scan: ItemScan, newestBuild: string, scannedIds: number[], listedIds: number[]): string[] {
  const reasons: string[] = [];
  if (buildNumberOf(newestBuild) > Number(scan.gameBuild)) {
    reasons.push("Forever is now " + newestBuild + "; the last scan was on " + scan.gameVersion + "." + scan.gameBuild + ".");
  }
  const scanned = new Set(scannedIds);
  const unscanned = listedIds.filter(function isUnscanned(itemId) {
    return !scanned.has(itemId);
  }).length;
  if (unscanned > 0) {
    reasons.push("Listed items the last scan didn't cover: " + unscanned + ".");
  }
  return reasons;
}

function bulletOf(reason: string): string {
  return "- " + reason;
}

export function reminderText(reasons: string[]): string {
  return ["The hidden-item scan is out of date:", ""].concat(reasons.map(bulletOf), ["", RESCAN_STEPS]).join("\n");
}

function lastScan(): ItemScan {
  const scan = publicData(ITEM_SCAN_FILE, "FOREVER_ITEM_SCAN");
  if (scan === undefined) {
    throw new Error(ITEM_SCAN_FILE + " holds no scan.");
  }
  return scan;
}

async function main(): Promise<void> {
  const newestBuild = await latestBuild();
  const scanned: number[] = JSON.parse(fs.readFileSync(SCANNED_ITEMS_FILE, "utf8"));
  const listed = scannedItemIds(publicData("items.js", "FOREVER_ITEMS"));
  const reasons = rescanReasons(lastScan(), newestBuild, scanned, listed);
  if (reasons.length === 0) {
    console.log("The item scan is current: Forever " + newestBuild + ", every listed item scanned.");
    return;
  }
  console.log(reasons.join("\n"));
  reportOutput(["reminder<<" + BODY_END, reminderText(reasons), BODY_END]);
}

if (import.meta.main) {
  main().catch(function report(error) {
    console.log("::error::Couldn't check the item scan: " + error.message);
    process.exitCode = 1;
  });
}
