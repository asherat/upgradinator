import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import "../tests/helpers/globals.ts";
import { itemsInGame } from "../web/src/item-catalog.ts";
import type { Item, ItemSource } from "../web/src/types.ts";
import { luaText } from "./lua-text.ts";
import { DATA_DIRECTORY } from "./public-data.ts";
import { gearRules } from "./rules-to-lua.ts";
import { ROOT } from "./wago.ts";

const ADDON = "UpgradinatorAuction";
const USAGE = "Usage: node tools/build-auction-addon.ts <AddOns folder>";
const PAGE_SCRIPTS = ["game-rules.js", "zone-guide.js"];
const ZONE_DATA = ["FOREVER_NPC_ZONES", "FOREVER_ZONES"];
const SEPARATOR = "|";

interface Packing {
  interfaces?: string[];
  fields?: string[];
  nested?: Record<string, string[]>;
}

type Entry = Record<string, unknown>;
type Reads = Map<string, Set<string>>;

const PACKED: Record<string, Packing> = {
  FOREVER_ITEMS: { interfaces: ["Item"], nested: { sources: ["ItemSource", "CraftSource"], weapon: ["WeaponStats"], randomSuffixes: ["RandomSuffix"] } },
  FOREVER_RECIPES: { interfaces: ["Recipe"] },
  FOREVER_CRAFTING_ITEMS: { fields: ["name", "quality", "vendorPrice", "bindOnPickup"] }
};
const TEXT_FIELDS = ["name"];

function isCraft(source: ItemSource): boolean {
  return source.type === "craft";
}

function withoutQuests(item: Item): Item {
  return Object.assign({}, item, { sources: (item.sources || []).filter(isCraft) });
}

function gameData(): Record<string, unknown> {
  const context = { window: {} as Record<string, unknown> };
  vm.createContext(context);
  const scripts = PAGE_SCRIPTS.map(function inPublic(name) { return path.join(ROOT, "web", "public", name); }).concat(fs.readdirSync(DATA_DIRECTORY).map(function inData(name) { return path.join(DATA_DIRECTORY, name); }));
  for (const script of scripts) {
    vm.runInContext(fs.readFileSync(script, "utf8"), context, { filename: script });
  }
  const data = JSON.parse(JSON.stringify(context.window));
  data.FOREVER_ITEMS = itemsInGame(data.FOREVER_ITEMS, data.FOREVER_ITEM_SCAN, data.FOREVER_LATER_ITEMS).map(withoutQuests);
  return data;
}

function fieldsRead(interfaces: string[], reads: Reads): string[] {
  const fields = new Set<string>();
  for (const name of interfaces) {
    for (const field of reads.get(name) || []) {
      fields.add(field);
    }
  }
  return Array.from(fields).sort();
}

function onlyFields(value: unknown, fields: string[]): unknown {
  if (Array.isArray(value)) {
    return value.map(function trimmed(entry) { return onlyFields(entry, fields); });
  }
  return Object.fromEntries(Object.entries(value as Entry).filter(function isRead(entry) { return fields.indexOf(entry[0]) !== -1; }));
}

function entriesOf(source: unknown): Entry[] {
  if (Array.isArray(source)) {
    return source;
  }
  return Object.entries(source as Record<string, Entry>).map(function withId(entry) {
    return Object.assign({ id: Number(entry[0]) }, entry[1]);
  });
}

function isNumberField(entries: Entry[], field: string): boolean {
  return entries.every(function holdsNumber(entry) {
    return entry[field] === undefined || entry[field] === null || typeof entry[field] === "number";
  });
}

function placeOf(shared: Map<string, number>, text: string): number {
  if (!shared.has(text)) {
    shared.set(text, shared.size + 1);
  }
  return shared.get(text) as number;
}

function sharedText(parts: Map<string, number>, value: unknown): string {
  if (!Array.isArray(value)) {
    return luaText(value);
  }
  return "{" + value.map(function partText(part) { return "part[" + placeOf(parts, luaText(part)) + "]"; }).join(",") + "}";
}

function packedText(name: string, source: unknown, packing: Packing, reads: Reads): string {
  const entries = entriesOf(source);
  const fields = ["id"].concat((packing.fields || fieldsRead(packing.interfaces || [], reads)).filter(function isOther(field) {
    return field !== "id" && entries.some(function holdsField(entry) { return entry[field] !== undefined && entry[field] !== null; });
  }));
  const shared: Record<string, Map<string, number>> = {};
  const parts = new Map<string, number>();
  for (const field of fields) {
    if (TEXT_FIELDS.indexOf(field) === -1 && !isNumberField(entries, field)) {
      shared[field] = new Map();
    }
  }
  function cellOf(entry: Entry, field: string): string {
    let value = entry[field];
    if (value === undefined || value === null) {
      return "";
    }
    if (packing.nested && packing.nested[field]) {
      value = onlyFields(value, fieldsRead(packing.nested[field], reads));
    }
    if (shared[field]) {
      return String(placeOf(shared[field], sharedText(parts, value)));
    }
    if (String(value).includes(SEPARATOR)) {
      throw new Error(field + " of " + entry.id + " holds the separator");
    }
    return String(value);
  }
  const rows = entries.map(function rowOf(entry) {
    return JSON.stringify(fields.map(function cellIn(field) { return cellOf(entry, field) + SEPARATOR; }).join(""));
  });
  const sharedLists = Object.keys(shared).map(function listText(field) {
    return field + "={" + Array.from(shared[field].keys()).join(",") + "}";
  });
  return "part = {" + Array.from(parts.keys()).join(",\n") + "}\naddon.packed." + name + " = {fields=" + luaText(fields) + ",isList=" + Array.isArray(source) + ",shared={" + sharedLists.join(",\n") + "},rows={\n" + rows.join(",\n") + "}}";
}

export function dataText(reads: Reads): string {
  const data = gameData();
  const lines = ["local _, addon = ...", "addon.packed = {}", "local part"];
  for (const name of Array.from(reads.get("Window") || []).concat(ZONE_DATA).sort()) {
    if (data[name] === undefined) {
      throw new Error("The addon reads " + name + ", which no data script sets");
    }
    if (PACKED[name]) {
      lines.push(packedText(name, data[name], PACKED[name], reads));
    } else {
      lines.push("addon.ruleData." + name + " = " + luaText(data[name]));
    }
  }
  return lines.join("\n") + "\n";
}

export function auctionAddonFiles(): Record<string, string> {
  const source = path.join(ROOT, "addons", ADDON);
  const files: Record<string, string> = {};
  for (const name of fs.readdirSync(source)) {
    files[name] = fs.readFileSync(path.join(source, name), "utf8");
  }
  const rules = gearRules();
  files["Rules.lua"] = rules.lua;
  files["Data.lua"] = dataText(rules.reads);
  return files;
}

function main(): void {
  const addonsFolder = process.argv[2];
  if (!addonsFolder || !fs.existsSync(addonsFolder)) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  const files = auctionAddonFiles();
  const target = path.join(addonsFolder, ADDON);
  fs.mkdirSync(target, { recursive: true });
  for (const name of Object.keys(files)) {
    fs.writeFileSync(path.join(target, name), files[name]);
  }
  console.log("Wrote " + target + ": " + Object.keys(files).map(function sizeOf(name) { return name + " " + Math.round(files[name].length / 1024) + " KB"; }).join(", "));
}

if (import.meta.main) {
  main();
}
