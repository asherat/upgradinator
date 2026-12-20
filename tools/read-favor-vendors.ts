import fs from "node:fs";
import vm from "node:vm";
import { isLuaTable, parseLuaValue } from "../web/src/lua.ts";
import type { LuaTable, LuaValue } from "../web/src/lua.ts";
import type { FavorItem } from "../web/src/craft-learning.ts";
import { writePublicData } from "./public-data.ts";
import { newestSaveFile } from "./saved-variables.ts";

export const FAVOR_ITEMS_FILE = "favor-items.js";
const SAVED_VARIABLES_FILE = "UpgradinatorProbe.lua";
const MERCHANTS_FAVOR_LINK = "currency:3402";
const VENDOR_READINGS = ["merchantsAfterUpdate", "merchants"];
const STANDING_LINE = /^Requires (\w+) with this faction\.$/;
const REPUTATION_TIER_NAMES = ["Hated", "Hostile", "Unfriendly", "Neutral", "Friendly", "Honored", "Revered", "Exalted"];
const ITEM_LINK = /item:(\d+)/;

function tableOf(value: LuaValue | undefined): LuaTable {
  if (isLuaTable(value)) {
    return value;
  }
  return {};
}

function listOf(value: LuaValue | undefined): LuaValue[] {
  return Object.values(tableOf(value));
}

function linkOf(item: LuaTable): string {
  const link = tableOf(item.link)["2"];
  if (typeof link === "string") {
    return link;
  }
  return "";
}

function favorCostOf(item: LuaTable): number | null {
  for (const cost of listOf(tableOf(item.costs).items)) {
    const packed = tableOf(cost);
    if (typeof packed["4"] === "string" && packed["4"].indexOf(MERCHANTS_FAVOR_LINK) !== -1 && typeof packed["3"] === "number") {
      return packed["3"];
    }
  }
  return null;
}

function tierOf(item: LuaTable): number {
  for (const line of listOf(item.requires)) {
    const match = STANDING_LINE.exec(String(line));
    if (match !== null) {
      return REPUTATION_TIER_NAMES.indexOf(match[1]);
    }
  }
  return -1;
}

function favorItemOf(item: LuaTable, favor: number): FavorItem {
  const tier = tierOf(item);
  if (tier === -1) {
    return { favor: favor };
  }
  return { favor: favor, tier: tier };
}

function addVendorItems(found: Record<string, FavorItem>, reading: LuaTable): void {
  for (const value of listOf(reading.items)) {
    const item = tableOf(value);
    const itemId = ITEM_LINK.exec(linkOf(item));
    const favor = favorCostOf(item);
    if (itemId !== null && favor !== null && found[itemId[1]] === undefined) {
      found[itemId[1]] = favorItemOf(item, favor);
    }
  }
}

function isFavorVendor(reading: LuaTable, favorVendorIds: number[]): boolean {
  return favorVendorIds.indexOf(Number(reading.npcId)) !== -1;
}

export function favorItemsOf(saved: LuaValue, favorVendorIds: number[]): Record<string, FavorItem> {
  const found: Record<string, FavorItem> = {};
  for (const character of listOf(tableOf(saved).characters)) {
    for (const readingName of VENDOR_READINGS) {
      for (const reading of listOf(tableOf(character)[readingName]).reverse()) {
        if (isFavorVendor(tableOf(reading), favorVendorIds)) {
          addVendorItems(found, tableOf(reading));
        }
      }
    }
  }
  return found;
}

function favorVendorIds(): number[] {
  const context = { window: {} as Window };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(new URL("../web/public/game-rules.js", import.meta.url), "utf8"), context);
  return context.window.GAME_RULES.favorVendorIds;
}

function byNumber(first: string, second: string): number {
  return Number(first) - Number(second);
}

function sortedItems(found: Record<string, FavorItem>): Record<string, FavorItem> {
  const sorted: Record<string, FavorItem> = {};
  for (const itemId of Object.keys(found).sort(byNumber)) {
    sorted[itemId] = found[itemId];
  }
  return sorted;
}

function main(): void {
  const wowFolder = process.argv[2];
  if (!wowFolder) {
    throw new Error("Usage: node tools/read-favor-vendors.ts \"<World of Warcraft or _forever_ folder>\"");
  }
  const file = newestSaveFile(wowFolder, SAVED_VARIABLES_FILE);
  if (file === null) {
    throw new Error("No " + SAVED_VARIABLES_FILE + " in that WoW folder. Copy addons/UpgradinatorProbe to the game, open each trade-camp vendor, then /reload.");
  }
  const text = fs.readFileSync(file, "utf8");
  const found = favorItemsOf(parseLuaValue(text.slice(text.indexOf("=") + 1)), favorVendorIds());
  const itemIds = Object.keys(found);
  if (itemIds.length === 0) {
    throw new Error("The probe's save holds no trade-camp vendor. Open each one with the probe installed, then /reload.");
  }
  const withStanding = itemIds.filter(function needsStanding(itemId) {
    return found[itemId].tier !== undefined;
  });
  writePublicData(FAVOR_ITEMS_FILE, { FOREVER_FAVOR_ITEMS: sortedItems(found) });
  console.log("Wrote web/public/data/" + FAVOR_ITEMS_FILE + ": " + itemIds.length + " items sold for Merchant's Favor, " + withStanding.length + " of them need a standing with the trade camp");
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
