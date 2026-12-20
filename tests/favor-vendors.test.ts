import test from "node:test";
import assert from "node:assert/strict";
import { parseLuaValue } from "../web/src/lua.ts";
import { favorItemsOf } from "../tools/read-favor-vendors.ts";

const FAVOR = "{ true, 135725, %COST%, \"|cnIQ2:|Hcurrency:3402:0|h[Merchant's Favor]|h|r\", \"Merchant's Favor\", [\"n\"] = 5, },";

function vendorItem(itemId: number, cost: number | null, requires: string[]): string[] {
  const costs = [];
  if (cost !== null) {
    costs.push(FAVOR.replace("%COST%", String(cost)));
  }
  return [
    "{",
    "[\"link\"] = { true, \"|cnIQ1:|Hitem:" + itemId + "::::::::30:1486::14:::::::|h[Pattern]|h|r\", [\"n\"] = 2, },",
    "[\"costs\"] = { [\"count\"] = " + costs.length + ", [\"items\"] = {", ...costs, "}, },",
    "[\"requires\"] = {", ...requires.map(function quoted(line) { return "\"" + line + "\","; }), "},",
    "},"
  ];
}

function vendor(npcId: number, items: string[][]): string[] {
  return ["{", "[\"npcId\"] = " + npcId + ",", "[\"items\"] = {", ...items.flat(), "},", "},"];
}

function probeSave(readings: string[][]): string {
  return [
    "UpgradinatorProbeDB = {",
    "[\"characters\"] = {",
    "[\"Test Hero\"] = {",
    "[\"merchantsAfterUpdate\"] = {", ...readings.flat(), "},",
    "},",
    "},",
    "}"
  ].join("\r\n");
}

test("the trade camp's Favor prices and standings are read from the probe's vendor readings, and other vendors and gold goods are left out", function readsFavorVendors() {
  const text = probeSave([
    vendor(248201, [
      vendorItem(250381, 45, ["Requires Leatherworking (65)"]),
      vendorItem(285291, 90, ["Requires Blacksmithing (270)", "Requires Honored with this faction."]),
      vendorItem(159, null, [])
    ]),
    vendor(256672, [vendorItem(262902, 15, [])])
  ]);
  const saved = parseLuaValue(text.slice(text.indexOf("=") + 1));
  assert.deepEqual(favorItemsOf(saved, [248201]), { 250381: { favor: 45 }, 285291: { favor: 90, tier: 5 } });
  assert.deepEqual(favorItemsOf(saved, []), {});
});

test("a later vendor reading wins over an earlier one, so reading the camp again after a patch takes the new prices", function newestReadingWins() {
  const text = probeSave([
    vendor(248201, [vendorItem(250381, 45, [])]),
    vendor(248201, [vendorItem(250381, 60, ["Requires Honored with this faction."])])
  ]);
  const saved = parseLuaValue(text.slice(text.indexOf("=") + 1));
  assert.deepEqual(favorItemsOf(saved, [248201]), { 250381: { favor: 60, tier: 5 } });
});
