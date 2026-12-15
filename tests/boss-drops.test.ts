import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import "./helpers/globals.ts";
import { dataGlobal, publicData } from "../tools/public-data.ts";

const BOSS_DROPS = Array.from(dataGlobal(fs.readFileSync(path.join(import.meta.dirname, "..", "web", "public", "boss-drops.js"), "utf8"), "FOREVER_BOSS_DROPS") || []);

test("every confirmed boss drop is gear we list, under one boss, and the boss has a zone", function bossDropsFitTheData() {
  const gearIds = new Set(publicData("items.js", "FOREVER_ITEMS").map(function idOf(item) { return item.id; }));
  const npcZones = publicData("npc-zones.js", "FOREVER_NPC_ZONES") || {};
  const listed = BOSS_DROPS.flatMap(function itemsOf(boss) { return boss.items; });
  assert.ok(listed.length > 0);
  assert.equal(new Set(listed).size, listed.length);
  assert.deepEqual(listed.filter(function isUnknown(itemId) { return !gearIds.has(itemId); }), []);
  assert.deepEqual(BOSS_DROPS.filter(function hasNoZone(boss) { return !npcZones[boss.npcId]; }), []);
});
