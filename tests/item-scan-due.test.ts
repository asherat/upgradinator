import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reminderText, rescanReasons, scanListIds } from "../tools/check-item-scan-due.ts";
import { scanListLua } from "../tools/build-scan-list.ts";
import type { ItemScan } from "../web/src/types.ts";

const SCAN: ItemScan = { gameVersion: "1.60.1", gameBuild: "71346", scannedAt: "2026-12-10", notInGame: [] };

test("a scan on the newest build that covered every listed item is current", function aCurrentScan() {
  assert.deepEqual(rescanReasons(SCAN, "1.60.1.71346", [1, 2, 3], [1, 2, 3]), []);
});

test("items that left the scan list need no rescan", function removedItemsNeedNoRescan() {
  assert.deepEqual(rescanReasons(SCAN, "1.60.1.71346", [1, 2, 3], [2]), []);
});

test("a newer Forever build makes a rescan due", function aNewerBuild() {
  assert.deepEqual(rescanReasons(SCAN, "1.60.2.71500", [1], [1]), ["Forever is now 1.60.2.71500; the last scan was on 1.60.1.71346."]);
});

test("a scan on a build newer than wago.tools lists is current", function aScanAheadOfWago() {
  assert.deepEqual(rescanReasons(SCAN, "1.60.1.71300", [1], [1]), []);
});

test("listed items the last scan didn't cover make a rescan due, counted", function unscannedItems() {
  assert.deepEqual(rescanReasons(SCAN, "1.60.1.71346", [1, 2], [1, 2, 3]), ["1 item in the scan list wasn't in the last scan."]);
  assert.deepEqual(rescanReasons(SCAN, "1.60.2.71500", [1], [2, 3]), [
    "Forever is now 1.60.2.71500; the last scan was on 1.60.1.71346.",
    "2 items in the scan list weren't in the last scan."
  ]);
});

test("the reminder lists every reason and how to rescan", function theReminder() {
  const text = reminderText(["First reason.", "Second reason."]);
  assert.match(text, /^The hidden-item scan is out of date:\n\n- First reason\.\n- Second reason\.\n\n/);
  assert.match(text, /\/fpscan/);
  assert.match(text, /tools\/check-item-scan\.ts/);
});

test("reads the item IDs of a CRLF scan list and of the committed one", function readsScanListIds() {
  assert.deepEqual(scanListIds(scanListLua([5, 9, 278273])), [5, 9, 278273]);
  assert.deepEqual(scanListIds(scanListLua([])), []);
  const committed = scanListIds(readFileSync("addons/ForeverPlannerScanner/ScanList.lua", "utf8"));
  assert.ok(committed.length > 1000);
  assert.ok(committed.every(Number.isInteger));
});
