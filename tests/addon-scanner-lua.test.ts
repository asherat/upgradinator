import test from "node:test";
import assert from "node:assert/strict";
import { wowClient } from "./helpers/wow.ts";
import type { WowClient } from "./helpers/wow.ts";

interface ScanResult {
  faction: string;
  label: string;
  standing: number;
}

interface ScannerSaved {
  items: { results: Record<number, ScanResult | string>; total: number; gameBuild: string };
}

const SCANNER = "addons/UpgradinatorScanner/UpgradinatorScanner.lua";

async function scannerWith(listLua: string, savedLua?: string): Promise<WowClient> {
  const wow = await wowClient();
  await wow.run(listLua);
  if (savedLua) {
    await wow.run(savedLua);
  }
  await wow.load(SCANNER);
  return wow;
}

function hasLine(lines: string[], text: string): boolean {
  return lines.some(function contains(line) {
    return line.includes(text);
  });
}

test("the real scan list loads and lists the hidden items", async function theRealScanListLoads() {
  const wow = await wowClient();
  await wow.load("addons/UpgradinatorScanner/ScanList.lua");
  const count = await wow.run("return #UpgradinatorScanList.items");
  assert.ok(typeof count === "number" && count > 4000);
  wow.close();
});

test("at login the scanner says how many listed items the last scan didn't cover", async function atLoginTheScannerSays() {
  const wow = await scannerWith("UpgradinatorScanList = { items = { 1, 2, 3 } }", "UpgradinatorScannerDB = { items = { results = { [1] = \"none\", [2] = \"unanswered\" } } }");
  await wow.run("fireEvent(\"PLAYER_LOGIN\")");
  await wow.run("advanceTime(9)");
  assert.deepEqual(wow.printed(), []);
  await wow.run("advanceTime(2)");
  assert.ok(hasLine(wow.printed(), "1 listed item hasn't been scanned yet. Type /upscan"));
  wow.close();
});

test("with nothing scanned it counts every item, and with everything scanned it stays quiet", async function withNothingScannedItCounts() {
  const fresh = await scannerWith("UpgradinatorScanList = { items = { 1, 2, 3 } }");
  await fresh.run("fireEvent(\"PLAYER_LOGIN\"); advanceTime(11)");
  assert.ok(hasLine(fresh.printed(), "3 listed items haven't been scanned yet"));
  fresh.close();
  const done = await scannerWith("UpgradinatorScanList = { items = { 1, 2 } }", "UpgradinatorScannerDB = { items = { results = { [1] = \"none\", [2] = \"none\" } } }");
  await done.run("fireEvent(\"PLAYER_LOGIN\"); advanceTime(11)");
  assert.deepEqual(done.printed(), []);
  done.close();
});

test("/upscan reads reputation requirements, marks silent items unanswered and saves the results", async function upscanReadsReputationRequirementsMarks() {
  const wow = await scannerWith("UpgradinatorScanList = { items = { 11, 12, 13, 14 } }");
  await wow.run("itemTooltips[11] = { \"Timbermaw Ring\", \"Requires Timbermaw Hold - Honored\" }; itemTooltips[12] = { \"Plain Ring\", \"Soulbound\" }; itemTooltips[14] = false");
  await wow.run("SlashCmdList.UPGRADINATORSCANNER(\"\")");
  assert.ok(hasLine(wow.printed(), "reading 4 items"));
  await wow.run("advanceTime(1)");
  assert.ok(hasLine(wow.printed(), "70% (3 of 4 items)"));
  await wow.run("advanceTime(20)");
  assert.ok(hasLine(wow.printed(), "finished: 4 items in 15 seconds, 1 need a reputation, 2 didn't answer. Type /reload"));
  const saved = wow.get<ScannerSaved>("UpgradinatorScannerDB").items;
  assert.deepEqual(saved.results[11], { faction: "Timbermaw Hold", label: "Honored", standing: 6 });
  assert.equal(saved.results[12], "none");
  assert.equal(saved.results[13], "unanswered");
  assert.equal(saved.results[14], "unanswered");
  assert.equal(saved.total, 4);
  assert.equal(saved.gameBuild, "71139");
  wow.close();
});

test("/upscan while a scan runs reports progress instead of starting again", async function upscanWhileAScanRuns() {
  const wow = await scannerWith("UpgradinatorScanList = { items = { 21 } }");
  await wow.run("SlashCmdList.UPGRADINATORSCANNER(\"\"); SlashCmdList.UPGRADINATORSCANNER(\"\")");
  assert.ok(hasLine(wow.printed(), "still scanning: 0 of 1 items."));
  wow.close();
});
