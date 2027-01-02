import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { inventoryCharacter, inventoryOf, tsmPrices, useRecipes } from "./helpers/fixtures.ts";
import { state } from "../web/src/state.ts";
import { folderReadsDone, useFolderScope } from "../web/src/folder-data.ts";
import { WOW_FOLDER } from "../web/src/wow-folder.ts";
import { boughtSeenAt, chooseCharacter, chooseProfession, guideForm, perksText, refreshGuideForm, startGuidePage, toggleBought } from "../web/src/ui/profession-page.ts";
import { isBoughtTick } from "../web/src/profession-plan.ts";
import { checklistGroups } from "../web/src/ui/profession-checklist.ts";
import type { ChecklistGroup, LessonRow, MaterialRow } from "../web/src/ui/profession-checklist.ts";
import type { VendorTip } from "../web/src/profession-stages.ts";
import type { CharacterTally } from "../web/src/profession-tallies.ts";
import type { SavedGuide, Snapshot } from "../web/src/types.ts";

function savedGuideOf(profession: string, from: number, to: number): SavedGuide {
  return {
    createdAt: 1,
    guide: { profession: profession, from: from, to: to, steps: [], lessons: [], total: 0, stuckAt: null },
    doneSteps: [],
    boughtMaterials: [],
    doneTasks: []
  };
}

function engineerWithPlan(skill: number, planTarget: number | null): Snapshot {
  const { character, snapshot } = resetPlanner([]);
  snapshot.professions = [{ name: "Engineering", skillPoints: skill, recipeIds: [] }];
  if (planTarget !== null) {
    character.professionGuides = { Engineering: savedGuideOf("Engineering", 1, planTarget) };
  }
  return snapshot;
}

test("the profession form keeps the saved plan's target skill", function keepsSavedTarget() {
  engineerWithPlan(50, 150);
  chooseProfession("Engineering");
  assert.equal(guideForm.from, 50);
  assert.equal(guideForm.to, 150);
});

test("the profession form is filled in again when the character's professions arrive after the page started", function filledInAgain() {
  const { snapshot } = resetPlanner([]);
  snapshot.professions = [];
  startGuidePage();
  assert.equal(guideForm.from, 1);
  snapshot.professions = [{ name: "Leatherworking", skillPoints: 165, recipeIds: [] }, { name: "Skinning", skillPoints: 271, recipeIds: [] }];
  refreshGuideForm();
  assert.equal(guideForm.profession, "Leatherworking");
  assert.equal(guideForm.from, 165);
});

test("choosing a character reads the folder again only when it uses another auction house", async function choosingReadsOnce() {
  const { character, snapshot } = resetPlanner([]);
  snapshot.professions = [{ name: "Tailoring", skillPoints: 80, recipeIds: [] }];
  character.professionGuides = { Tailoring: savedGuideOf("Tailoring", 1, 150) };
  useRecipes([]);
  let reads = 0;
  WOW_FOLDER.loadHandle = async function countedLoad() {
    reads += 1;
    return null;
  };
  let faction = "Horde";
  useFolderScope({
    currentPriceScope: function pageScope() { return { ruleset: "Normal", faction: faction }; },
    questieItemIds: function noItems() { return []; },
    questieQuestIds: function noQuests() { return []; }
  });
  state.tsm = tsmPrices({ scope: "Normal-Horde", readFor: { ruleset: "Normal", faction: "Horde" } });
  chooseCharacter(character.slug);
  assert.equal(guideForm.profession, "Tailoring");
  assert.deepEqual(character.professionGuides.Tailoring.stepRoutes, {}, "a plan saved without its routes gets them");
  assert.equal(reads, 0);
  faction = "Alliance";
  chooseCharacter(character.slug);
  assert.equal(state.tsm, null);
  await folderReadsDone();
  assert.equal(reads, 1);
  localStorage.clear();
});

test("the profession form aims for the end of the next trainer rank without a plan, or once the plan's target is reached", function aimsForRankEnd() {
  engineerWithPlan(50, null);
  chooseProfession("Engineering");
  assert.equal(guideForm.to, 75);
  engineerWithPlan(75, null);
  chooseProfession("Engineering");
  assert.equal(guideForm.to, 150);
  engineerWithPlan(160, 150);
  chooseProfession("Engineering");
  assert.equal(guideForm.to, 225);
});

test("the profession form aims for the end of a rank the character already trained, as the docs say", function aimsForTrainedRank() {
  const snapshot = engineerWithPlan(60, null);
  snapshot.professions[0].maxSkillPoints = 150;
  chooseProfession("Engineering");
  assert.equal(guideForm.to, 150);
  snapshot.professions[0].maxSkillPoints = 165;
  chooseProfession("Engineering");
  assert.equal(guideForm.to, 150, "a race's bonus doesn't move the end of a rank");
});

test("Refresh moves the from skill up to the character's new skill and keeps the target", function refreshMovesFrom() {
  const snapshot = engineerWithPlan(50, 150);
  chooseProfession("Engineering");
  guideForm.to = 200;
  snapshot.professions[0].skillPoints = 80;
  refreshGuideForm();
  assert.equal(guideForm.profession, "Engineering");
  assert.equal(guideForm.from, 80);
  assert.equal(guideForm.to, 200);
});

test("Refresh aims the form at the plan's target or the next rank's end once the new skill reaches the old target", function refreshAimsAtTarget() {
  const snapshot = engineerWithPlan(50, 150);
  chooseProfession("Engineering");
  guideForm.to = 100;
  snapshot.professions[0].skillPoints = 120;
  refreshGuideForm();
  assert.equal(guideForm.to, 150);
  snapshot.professions[0].skillPoints = 160;
  refreshGuideForm();
  assert.equal(guideForm.to, 225);
});

function patternRow(recipeId: number, fromVendor: boolean): LessonRow {
  return { key: recipeId, itemId: recipeId + 1000, patternItemId: recipeId + 1000, name: "Formula " + recipeId, where: "from skill 290", cost: 90000, hasCost: true, source: { text: "", lines: [] }, skipNote: null, fromVendor: fromVendor, heldBy: null };
}

function materialRow(itemId: number, fromVendor: boolean): MaterialRow {
  return { key: "Artisan:" + itemId, itemId: itemId, count: 10, quantity: "10×", cost: 1000, hasPrice: true, fromVendor: fromVendor, bought: false, moreLater: false, buyer: "" };
}

function neverSaved(): number {
  return 0;
}

function shopGroupOf(materials: MaterialRow[], patterns: LessonRow[], vendorTips: VendorTip[]): ChecklistGroup | undefined {
  const saved = savedGuideOf("Enchanting", 225, 300);
  const groups = checklistGroups(saved, { rankName: "Artisan", ownName: "Test Hero", ownTally: undefined, altParts: [], materials: materials, patterns: patterns, vendorTips: vendorTips, knownRecipeIds: [], lookOf: function look() { return { icon: "", nameClass: "" }; }, savedAt: neverSaved, firstNumber: 1 });
  return groups.find(function isShop(group) { return group.key === "shop"; });
}

function shopHeading(materials: MaterialRow[], patterns: LessonRow[], vendorTips: VendorTip[] = []): string {
  const shop = shopGroupOf(materials, patterns, vendorTips);
  assert.ok(shop);
  return shop.place;
}

test("the crafter's shopping heading names the vendor when a pattern is sold by one, not only by its materials", function shoppingHeadingNamesVendor() {
  assert.equal(shopHeading([materialRow(11176, false)], [patternRow(51429, true)]), "· auction house and vendor");
  assert.equal(shopHeading([], [patternRow(51429, true)]), "· vendor");
  assert.equal(shopHeading([materialRow(11176, false)], [patternRow(51429, false)]), "· auction house");
  assert.equal(shopHeading([], [patternRow(51429, false)]), "· auction house");
});

test("a buy line says there's more to buy later when a costly step buys the rest after a /reload", function saysMoreLater() {
  const later = Object.assign(materialRow(11176, false), { moreLater: true });
  const shop = shopGroupOf([later, materialRow(2840, true)], [], []);
  assert.ok(shop);
  assert.deepEqual(shop.lines.map(function noteOf(line) { return line.note; }), ["on the auction house, more later", "from a vendor"]);
});

test("a buy tick counts until the buyer's save is newer than the tick, and a tick without a time always counts", function buyTicksEndAtNewerSave() {
  const saved = Object.assign(savedGuideOf("Enchanting", 225, 300), { boughtMaterials: ["a", "b", "c"], boughtAt: { a: 2000, b: 500 } });
  assert.equal(isBoughtTick(saved, "a", 1000), true);
  assert.equal(isBoughtTick(saved, "b", 1000), false);
  assert.equal(isBoughtTick(saved, "b", 0), true);
  assert.equal(isBoughtTick(saved, "c", 1000), true);
  assert.equal(isBoughtTick(saved, "d", 0), false);
});

test("a vendor buy is seen in the next save, an auction house buy only once the mailbox was read too", function buysSeenAt() {
  resetPlanner();
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { writtenAt: 5000, mailReadAt: 3000 })]);
  assert.deepEqual([boughtSeenAt("Test Hero", false), boughtSeenAt("Test Hero", true), boughtSeenAt("Nobody", true)], [5000, 3000, 0]);
});

test("ticking a buy that a newer save ended ticks it again with a new time, and unticking forgets it", function retickEndedBuy() {
  const saved = Object.assign(savedGuideOf("Enchanting", 225, 300), { boughtMaterials: ["b"], boughtAt: { b: 500 } });
  toggleBought(saved, "b", false);
  assert.deepEqual(saved.boughtMaterials, ["b"]);
  assert.ok((saved.boughtAt || {}).b > 500);
  assert.equal(isBoughtTick(saved, "b", 1000), true);
  toggleBought(saved, "b", true);
  assert.deepEqual([saved.boughtMaterials, saved.boughtAt], [[], {}]);
});

test("the crafter's shopping group takes only its own vendor tips, names the vendor only for one that says buy, and isn't made by tips alone", function shoppingHeadingForVendorTips() {
  const buy: VendorTip = { itemId: 4364, buyer: "", price: 43, buy: true };
  const avoid: VendorTip = { itemId: 4404, buyer: "", price: 90, buy: false };
  const altBuy: VendorTip = { itemId: 4363, buyer: "Alt", price: 180, buy: true };
  assert.equal(shopHeading([materialRow(11176, false)], [], [buy, altBuy]), "· auction house and vendor");
  assert.equal(shopHeading([materialRow(11176, false)], [], [avoid, altBuy]), "· auction house");
  assert.deepEqual(shopGroupOf([materialRow(11176, false)], [], [buy, avoid, altBuy])?.vendorTips, [buy, avoid]);
  assert.equal(shopGroupOf([], [], [buy]), undefined);
});

test("an alt's checklist group takes the vendor tips for what that alt buys", function altVendorTips() {
  const altBuy: VendorTip = { itemId: 4363, buyer: "Alt", price: 180, buy: true };
  const alt: CharacterTally = { name: "Alt", receives: new Map(), crafts: new Map(), sends: new Map(), bank: new Map(), bags: new Map() };
  const altRow = Object.assign(materialRow(2840, false), { key: "Artisan:2840:Alt", buyer: "Alt" });
  const groups = checklistGroups(savedGuideOf("Enchanting", 225, 300), { rankName: "Artisan", ownName: "Test Hero", ownTally: undefined, altParts: [{ rankName: "Artisan", tally: alt, materials: [altRow], vendorTips: [altBuy] }], materials: [altRow, materialRow(11176, false)], patterns: [], vendorTips: [altBuy], knownRecipeIds: [], lookOf: function look() { return { icon: "", nameClass: "" }; }, savedAt: neverSaved, firstNumber: 1 });
  assert.deepEqual(groups.map(function tipsOf(group) { return [group.key, group.vendorTips.length]; }), [["Alt", 1], ["shop", 0]]);
});

test("the options line names only the perks the addon read for the character", function perksLine() {
  const { character, state } = resetPlanner();
  assert.equal(perksText(character), "");
  state.snapshots[character.slug] = Object.assign({}, state.snapshots[character.slug], { perks: { Bartering: 2 } });
  assert.equal(perksText(character), "Bartering 2");
  state.snapshots[character.slug] = Object.assign({}, state.snapshots[character.slug], { perks: { "Working Overtime": 3, Bartering: 1 } });
  assert.equal(perksText(character), "Working Overtime 3 · Bartering 1");
  assert.equal(perksText(null), "");
});
