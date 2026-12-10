import fs from "node:fs";
import path from "node:path";
import type { Item } from "../web/src/types.ts";
import { parseLuaValue } from "../web/src/lua.ts";
import { publicData, writePublicData } from "./public-data.ts";
import { ROOT } from "./wago.ts";
import { scannedItemIds } from "./build-scan-list.ts";

type Reputations = ReturnType<typeof publicData<"FOREVER_REPUTATIONS">>;

interface ScanAnswer {
  faction: string;
  standing: number;
  label: string;
}

interface Scan {
  total: number;
  gameVersion: string;
  gameBuild: string;
  scannedAt: number;
  results: Record<string, ScanAnswer | "none" | "unanswered">;
}

interface PlannerData {
  items: Item[];
  reputations: Reputations;
}

interface ReputationCheck {
  found: number;
  lines: string[];
  itemsById: Map<number, Item>;
}

export const ITEM_SCAN_FILE = "item-scan.js";
export const SCANNED_ITEMS_FILE = path.join(ROOT, "data", "scanned-items.json");
const SAVED_VARIABLES_FILE = "ForeverPlannerScanner.lua";
const NO_REQUIREMENT = "none";
const NO_ANSWER = "unanswered";

function plannerData(): PlannerData {
  return { items: publicData("items.js", "FOREVER_ITEMS"), reputations: publicData("reputations.js", "FOREVER_REPUTATIONS") };
}

function accountFolders(wowFolder: string): string[] {
  const candidates = [path.join(wowFolder, "WTF", "Account"), path.join(wowFolder, "_forever_", "WTF", "Account")];
  return candidates.filter(function exists(folder) {
    return fs.existsSync(folder);
  });
}

function newestSaveFile(wowFolder: string): string | null {
  let newest: string | null = null;
  for (const accounts of accountFolders(wowFolder)) {
    for (const account of fs.readdirSync(accounts)) {
      const file = path.join(accounts, account, "SavedVariables", SAVED_VARIABLES_FILE);
      if (fs.existsSync(file) && (newest === null || fs.statSync(file).mtimeMs > fs.statSync(newest).mtimeMs)) {
        newest = file;
      }
    }
  }
  return newest;
}

function scanResults(file: string): Scan {
  const text = fs.readFileSync(file, "utf8");
  const saved = parseLuaValue(text.slice(text.indexOf("=") + 1)) as { items?: Scan } | null;
  if (!saved || !saved.items || !saved.items.results) {
    throw new Error("The scanner's save has no item scan yet. Run /fpscan in game, then /reload.");
  }
  return saved.items;
}

function itemName(itemsById: Map<number, Item>, itemId: string | number): string {
  const item = itemsById.get(Number(itemId));
  if (item === undefined) {
    return "item " + itemId;
  }
  return item.name;
}

function requirementText(factionName: string | undefined, tier: number): string {
  const tierNames = ["Hated", "Hostile", "Unfriendly", "Neutral", "Friendly", "Honored", "Revered", "Exalted"];
  return factionName + " " + tierNames[tier];
}

function factionNames(reputations: Reputations): Map<number, string> {
  const names = new Map<number, string>();
  for (const name of Object.keys(reputations)) {
    names.set(reputations[name].id, name);
  }
  return names;
}

function factionIdOf(reputations: Reputations, factionName: string): number | null {
  if (reputations[factionName] === undefined) {
    return null;
  }
  return reputations[factionName].id;
}

function reputationDifferences(scan: Scan, data: PlannerData): ReputationCheck {
  const itemsById = new Map(data.items.map(function byId(item): [number, Item] {
    return [item.id, item];
  }));
  const namesById = factionNames(data.reputations);
  const lines: string[] = [];
  let found = 0;
  for (const itemId of Object.keys(scan.results)) {
    const result = scan.results[itemId];
    const known = itemsById.get(Number(itemId))?.reputationRequirement;
    if (result === NO_ANSWER) {
      continue;
    }
    if (result === NO_REQUIREMENT) {
      if (known) {
        lines.push("  " + itemName(itemsById, itemId) + " (" + itemId + "): the data says " + requirementText(namesById.get(known.factionId), known.tier) + ", the game shows none");
      }
      continue;
    }
    found += 1;
    const scanned = { factionId: factionIdOf(data.reputations, result.faction), tier: result.standing - 1 };
    if (!known) {
      lines.push("  " + itemName(itemsById, itemId) + " (" + itemId + "): the game says " + result.faction + " " + result.label + ", the data has none");
    } else if (known.factionId !== scanned.factionId || known.tier !== scanned.tier) {
      lines.push("  " + itemName(itemsById, itemId) + " (" + itemId + "): the data says " + requirementText(namesById.get(known.factionId), known.tier) + ", the game says " + result.faction + " " + result.label);
    }
  }
  return { found: found, lines: lines, itemsById: itemsById };
}

function byNumber(first: number, second: number): number {
  return first - second;
}

function notInGame(scan: Scan): number[] {
  return Object.keys(scan.results).filter(function wasUnanswered(itemId) {
    return scan.results[itemId] === NO_ANSWER;
  }).map(Number).sort(byNumber);
}

function scannedIds(scan: Scan): number[] {
  return Object.keys(scan.results).map(Number).sort(byNumber);
}

function unscannedCount(scan: Scan, data: PlannerData): number {
  return scannedItemIds(data.items).filter(function isUnscanned(itemId) {
    return scan.results[itemId] === undefined;
  }).length;
}

function dateOf(seconds: number): string {
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}

function main(): void {
  const wowFolder = process.argv[2];
  if (!wowFolder) {
    throw new Error("Usage: node tools/check-item-scan.ts \"<World of Warcraft or _forever_ folder>\"");
  }
  const file = newestSaveFile(wowFolder);
  if (file === null) {
    throw new Error("No " + SAVED_VARIABLES_FILE + " in that WoW folder. Run /fpscan in game, then /reload.");
  }
  const scan = scanResults(file);
  const data = plannerData();
  const reputations = reputationDifferences(scan, data);
  const missing = notInGame(scan);
  console.log("Scan of " + scan.total + " items in game " + scan.gameVersion + "." + scan.gameBuild + " on " + dateOf(scan.scannedAt));
  console.log("Not in the game, left out of the planner: " + missing.length);
  for (const itemId of missing) {
    console.log("  " + itemName(reputations.itemsById, itemId) + " (" + itemId + ")");
  }
  if (reputations.lines.length === 0) {
    console.log("Reputation requirements: " + reputations.found + " found, all match the item data");
  } else {
    console.log("Reputation requirements that differ from the item data: " + reputations.lines.length);
    console.log(reputations.lines.join("\n"));
  }
  const unscanned = unscannedCount(scan, data);
  if (unscanned > 0) {
    throw new Error(unscanned + " listed items weren't in this scan, so nothing was written. Copy addons/ForeverPlannerScanner to the game again, /fpscan, /reload and run this again.");
  }
  const output = { gameVersion: scan.gameVersion, gameBuild: scan.gameBuild, scannedAt: dateOf(scan.scannedAt), notInGame: missing };
  writePublicData(ITEM_SCAN_FILE, { FOREVER_ITEM_SCAN: output });
  fs.writeFileSync(SCANNED_ITEMS_FILE, JSON.stringify(scannedIds(scan)) + "\n");
  console.log("Wrote web/public/data/" + ITEM_SCAN_FILE + " and data/" + path.basename(SCANNED_ITEMS_FILE));
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
