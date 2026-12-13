import fs from "node:fs";
import path from "node:path";
import type { Item } from "../web/src/types.ts";
import { ROOT } from "./wago.ts";
import { publicData } from "./public-data.ts";

const OUTPUT_FILE = path.join(ROOT, "addons", "UpgradinatorScanner", "ScanList.lua");
const ITEMS_PER_LINE = 20;

function isFromSimulator(item: Item): boolean {
  return item.fromSimulator === true;
}

function idOf(item: Item): number {
  return item.id;
}

function byNumber(first: number, second: number): number {
  return first - second;
}

export function scannedItemIds(items: Item[]): number[] {
  return items.filter(isFromSimulator).map(idOf).sort(byNumber);
}

function luaLines(ids: number[]): string[] {
  const lines: string[] = [];
  for (let start = 0; start < ids.length; start += ITEMS_PER_LINE) {
    lines.push("    " + ids.slice(start, start + ITEMS_PER_LINE).join(", ") + ",");
  }
  return lines;
}

export function scanListLua(ids: number[]): string {
  const lines = ["UpgradinatorScanList = {", "  items = {"].concat(luaLines(ids), ["  }", "}", ""]);
  return lines.join("\r\n");
}

function main(): void {
  const ids = scannedItemIds(publicData("items.js", "FOREVER_ITEMS"));
  fs.writeFileSync(OUTPUT_FILE, scanListLua(ids));
  console.error("Wrote " + ids.length + " items to " + path.relative(ROOT, OUTPUT_FILE));
}

if (import.meta.main) {
  main();
}
