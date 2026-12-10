import test from "node:test";
import assert from "node:assert/strict";
import { reminderText, rescanReasons } from "../tools/check-item-scan-due.ts";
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
  assert.deepEqual(rescanReasons(SCAN, "1.60.1.71346", [1, 2], [1, 2, 3]), ["Listed items the last scan didn't cover: 1."]);
  assert.deepEqual(rescanReasons(SCAN, "1.60.2.71500", [1], [2, 3]), [
    "Forever is now 1.60.2.71500; the last scan was on 1.60.1.71346.",
    "Listed items the last scan didn't cover: 2."
  ]);
});

test("the reminder lists every reason and how to rescan", function theReminder() {
  const text = reminderText(["First reason.", "Second reason."]);
  assert.match(text, /^The hidden-item scan is out of date:\n\n- First reason\.\n- Second reason\.\n\n/);
  assert.match(text, /\/fpscan/);
  assert.match(text, /tools\/check-item-scan\.ts/);
});
