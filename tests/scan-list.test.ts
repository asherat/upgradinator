import test from "node:test";
import assert from "node:assert/strict";
import { scanListLua, scannedItemIds } from "../tools/build-scan-list.ts";
import type { Item } from "../web/src/types.ts";

function itemOf(id: number, fields?: Partial<Item>): Item {
  return Object.assign({ id: id, name: "Test item " + id, quality: "RARE", slot: "HEAD", itemSubclass: "Leather", stats: {}, effects: [] }, fields);
}

test("the scan list holds only the simulator's items, in number order", function onlySimulatorItems() {
  const items = [itemOf(100, { fromSimulator: true }), itemOf(5), itemOf(9, { fromSimulator: true }), itemOf(10, { fromSimulator: true }), itemOf(7, { fromSimulator: false })];
  assert.deepEqual(scannedItemIds({ items: items, recipes: [], craftingItems: {} }), [9, 10, 100]);
});

test("the scan list also holds what recipes make and use when no item data knows it, each once", function unconfirmedCrafts() {
  const recipes = [
    { id: 1, profession: "Alchemy", itemId: 50, quantity: 1, reagents: [[2589, 2], [60, 1]] as [number, number][] },
    { id: 2, profession: "Alchemy", itemId: 5, quantity: 1, reagents: [[60, 3]] as [number, number][] },
    { id: 3, profession: "Enchanting", itemId: null, quantity: 1, reagents: [[2589, 1]] as [number, number][] }
  ];
  assert.deepEqual(scannedItemIds({ items: [itemOf(5)], recipes: recipes, craftingItems: { 2589: { name: "Linen Cloth" } } }), [50, 60]);
});

test("the scan list puts twenty items on a line, each followed by a comma, with Windows line endings", function twentyItemsPerLine() {
  const ids: number[] = [];
  for (let id = 1; id <= 21; id += 1) {
    ids.push(id);
  }
  assert.equal(scanListLua(ids), [
    "UpgradinatorScanList = {",
    "  items = {",
    "    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20,",
    "    21,",
    "  }",
    "}",
    ""
  ].join("\r\n"));
});

test("an empty scan list is still a Lua table", function emptyScanList() {
  assert.equal(scanListLua([]), "UpgradinatorScanList = {\r\n  items = {\r\n  }\r\n}\r\n");
});
