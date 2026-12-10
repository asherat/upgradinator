import test from "node:test";
import assert from "node:assert/strict";

import { buildAt, changeLines, itemChanges, reagentMismatches, recipeChanges } from "../tools/game-build-changes.ts";
import type { GameFiles } from "../tools/game-build-changes.ts";
import type { Recipe } from "../web/src/crafting-plan.ts";

const TAILORING = "197";
const ENGINEERING = "202";

function ability(id: string, spell: string, skillLine: string, yellow: string, grey: string): Record<string, string> {
  return { ID: id, Spell: spell, SkillLine: skillLine, TrivialSkillLineRankLow: yellow, TrivialSkillLineRankHigh: grey };
}

function reagents(spell: string, counts: [string, string][]): Record<string, string> {
  const row: Record<string, string> = { SpellID: spell };
  for (let slot = 0; slot < 8; slot += 1) {
    row["Reagent_" + slot] = counts[slot]?.[0] ?? "0";
    row["ReagentCount_" + slot] = counts[slot]?.[1] ?? "0";
  }
  return row;
}

function item(id: string, name: string, sellPrice: string, inventoryType = "0"): Record<string, string> {
  return { ID: id, Display_lang: name, SellPrice: sellPrice, InventoryType: inventoryType };
}

const ITEMS = [item("4339", "Bolt of Mageweave", "600"), item("8343", "Heavy Silken Thread", "500"), item("254043", "Black Cord", "10189")];
const SPELL_NAMES = [{ ID: "9001", Name_lang: "Black Cord" }, { ID: "9002", Name_lang: "Mageweave Bag" }, { ID: "9003", Name_lang: "Shadow Cord" }, { ID: "9004", Name_lang: "Copper Gizmo" }];

function gameFiles(overrides: Partial<GameFiles>): GameFiles {
  return { items: ITEMS, abilities: [], reagents: [], spellNames: SPELL_NAMES, ...overrides };
}

function recipe(id: number, profession: string, reagentList: [number, number][]): Recipe {
  return { id: id, profession: profession, itemId: null, quantity: 1, reagents: reagentList };
}

const OLD = gameFiles({
  abilities: [ability("55502", "9001", TAILORING, "195", "215"), ability("55503", "9002", TAILORING, "200", "220")],
  reagents: [reagents("9001", [["4339", "28"], ["8343", "4"]]), reagents("9002", [["4339", "6"]])]
});

const RECIPES = [recipe(55502, "Tailoring", [[4339, 28], [8343, 4]]), recipe(55503, "Tailoring", [[4339, 6]])];

test("takes the newest Forever build that was out at a given time", function takesTheNewestBuild() {
  const builds = [
    { version: "1.60.1.71346", created_at: "2026-12-09 00:58:07" },
    { version: "1.60.1.71309", created_at: "2026-12-05 00:57:08" },
    { version: "1.60.1.71139", created_at: "2026-11-25 19:13:07" }
  ];
  assert.equal(buildAt(builds, Date.parse("2026-12-03T20:14:00Z")), "1.60.1.71139");
  assert.equal(buildAt(builds, Date.parse("2026-12-05T00:57:08Z")), "1.60.1.71309");
  assert.throws(function beforeEveryBuild() { buildAt(builds, Date.parse("2026-11-01T00:00:00Z")); });
});

test("lists a recipe's new reagent counts and skill levels by name", function listsNewReagentCounts() {
  const current = gameFiles({
    abilities: [ability("55502", "9001", TAILORING, "195", "215"), ability("55503", "9002", TAILORING, "205", "220")],
    reagents: [reagents("9001", [["4339", "20"], ["8343", "4"]]), reagents("9002", [["4339", "6"]])]
  });
  assert.deepEqual(recipeChanges(OLD, current, RECIPES).changed, [
    "Black Cord (55502, Tailoring): Bolt of Mageweave 28 → 20",
    "Mageweave Bag (55503, Tailoring): yellow 200 → 205"
  ]);
});

test("lists new recipes of the planner's professions and recipes taken out", function listsNewRecipes() {
  const current = gameFiles({
    abilities: [
      ability("55502", "9001", TAILORING, "195", "215"),
      ability("55504", "9003", TAILORING, "250", "270"),
      ability("55505", "9004", ENGINEERING, "1", "30"),
      ability("55506", "9005", TAILORING, "0", "0")
    ],
    reagents: OLD.reagents
  });
  const changes = recipeChanges(OLD, current, RECIPES);
  assert.deepEqual(changes.added, ["Shadow Cord (55504, Tailoring)"]);
  assert.deepEqual(changes.removed, ["Mageweave Bag (55503, Tailoring)"]);
  assert.deepEqual(changes.changed, []);
});

test("leaves out recipes the planner doesn't have and columns a new build added", function leavesOutUnknownRecipes() {
  const old = gameFiles({ abilities: [ability("70000", "9004", ENGINEERING, "1", "30")].concat(OLD.abilities), reagents: OLD.reagents });
  const withNewColumn = OLD.abilities.map(function addColumn(row) { return { ...row, Field_1_61_0: "7" }; });
  const current = gameFiles({ abilities: [ability("70000", "9004", ENGINEERING, "5", "35")].concat(withNewColumn), reagents: OLD.reagents });
  assert.deepEqual(recipeChanges(old, current, RECIPES), { changed: [], added: [], removed: [] });
});

test("lists changed columns of items the planner knows, and new gear", function listsChangedItems() {
  const old = gameFiles({ items: [item("254043", "Black Cord", "10189", "6"), item("4339", "Bolt of Mageweave", "600")] });
  const current = gameFiles({
    items: [item("254043", "Black Cord", "5000", "6"), item("4339", "Bolt of Mageweave", "700"), item("280000", "Shadow Cord", "20000", "6"), item("280001", "Shadow Thread", "100")]
  });
  assert.deepEqual(itemChanges(old, current, new Set(["254043"])), {
    changed: ["Black Cord (254043): SellPrice 10189 → 5000"],
    added: ["Shadow Cord (280000)"],
    removed: []
  });
});

test("lists recipes whose reagents in the planner's data differ from the game files, or that the game files lack", function listsReagentMismatches() {
  const ours = [recipe(55502, "Tailoring", [[4339, 28], [8343, 4]]), recipe(55503, "Tailoring", [[4339, 5]]), recipe(60000, "Tailoring", [[4339, 1]])];
  assert.deepEqual(reagentMismatches(OLD, ours), [
    "Mageweave Bag (55503, Tailoring): ours 5 Bolt of Mageweave; game files 6 Bolt of Mageweave",
    "Tailoring recipe 60000: not in the game files"
  ]);
});

test("adds up a reagent that fills two slots", function addsUpAReagent() {
  const twoSlots = gameFiles({ abilities: OLD.abilities, reagents: [reagents("9001", [["4339", "20"], ["8343", "4"], ["4339", "8"]]), reagents("9002", [["4339", "6"]])] });
  assert.deepEqual(reagentMismatches(twoSlots, [recipe(55502, "Tailoring", [[4339, 28], [8343, 4]])]), []);
});

test("prints each kind of change under its own heading with a count", function printsEachKind() {
  assert.deepEqual(changeLines("Items", { changed: ["Black Cord (254043): SellPrice 10189 → 5000"], added: [], removed: ["Old Cord (1)"] }), [
    "",
    "Items changed (1)",
    "  Black Cord (254043): SellPrice 10189 → 5000",
    "",
    "Items removed (1)",
    "  Old Cord (1)"
  ]);
  assert.deepEqual(changeLines("Items", { changed: [], added: [], removed: [] }), []);
});
