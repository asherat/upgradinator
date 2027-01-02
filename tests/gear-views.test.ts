import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { candidateOf, inventoryCharacter, inventoryOf, listed, questieDetails, questieItem, sampleItem, slotOf, trainerRecipe, tsmPrices, useRecipes } from "./helpers/fixtures.ts";
import { withEnchant } from "../web/src/enchants.ts";
import { itemWithSuffix } from "../web/src/scoring.ts";
import { priorityListView } from "../web/src/ui/upgrade-rows.ts";
import { forgetAllEntries } from "../web/src/keyed-cache.ts";
import { state } from "../web/src/state.ts";
import { buyListView, buyRowPickView, buyRowView } from "../web/src/ui/buy-list.ts";
import type { BuyCandidate } from "../web/src/ui/buy-list.ts";
import { characterHeader, gearPageView } from "../web/src/ui/character-header.ts";
import { comparisonTooltipView } from "../web/src/ui/comparison-tooltip.ts";
import { folderTopControlsView } from "../web/src/ui/folder-controls.ts";
import { addBestUpgrades, characterPlan, gearPlanView, toggleBuy, togglePick } from "../web/src/ui/gear-plan.ts";
import type { PlanEntry } from "../web/src/ui/gear-plan.ts";
import type { PlanKind } from "../web/src/plan-placement.ts";
import { itemIconUrl } from "../web/src/ui/item-icon.ts";
import { moneyAmountView } from "../web/src/ui/money-amount.ts";
import { chooseGearList, gearListView } from "../web/src/ui/gear-view.ts";
import { notInterestedView, pruneNotInterested } from "../web/src/ui/not-interested.ts";
import { paperDollSlotView } from "../web/src/ui/paper-doll-slot.ts";
import { priorityEntryView } from "../web/src/ui/priority-entry.ts";
import { planEntryView } from "../web/src/ui/plan-entry.ts";
import { chooseGearFor, playControlsView } from "../web/src/ui/play-controls.ts";
import { topBarControlsView } from "../web/src/ui/top-bar.ts";
import { upgradeOptionPickView, upgradeOptionView } from "../web/src/ui/upgrade-option.ts";
import type { BuyDetails, Candidate, CraftSource, EnchantChoice, EnchantMaker, Item, ItemSource, UpgradeOptions } from "../web/src/types.ts";

const ICONS = "https://render.worldofwarcraft.com/forever-eu/icons/56/";
const COIN_COPPER: Record<string, number> = { gold: 10000, silver: 100, copper: 1 };

function optionsWithBest(slotKey: string, item: Item, gain?: number): UpgradeOptions {
  return { slotDefinition: slotOf(slotKey), best: candidateOf(item, { gain: gain || 0 }), quicker: null, onTheWay: null, priority: 0 };
}

function planEntryOf(kind: PlanKind, fields?: Partial<PlanEntry>): PlanEntry {
  return Object.assign({ key: "entry", slotKey: "HEAD", slotLabel: "Head", item: sampleItem({}), kind: kind, source: null, price: null, enchant: null, offPathNote: "", trainingNote: "", reputationNote: "" }, fields);
}

function dropSource(npc: string): ItemSource {
  return { type: "drop", npcId: 1, npc: npc, zone: "Tanaris" };
}

function shownCopperOf(copper: number, short: boolean | undefined): number {
  const view = moneyAmountView(copper, short);
  let total = 0;
  for (const part of view.coins) {
    total += part.value * COIN_COPPER[part.coin];
  }
  if (view.isNegative) {
    return -total;
  }
  return total;
}

test("the gear plan shows nothing until the selected character has a save", function gearPlanNeedsSave() {
  resetPlanner([]);
  state.snapshots = {};
  assert.equal(gearPlanView(), null);
});

test("an empty gear plan says so and offers the best upgrades only when there are some", function emptyGearPlan() {
  const helm = sampleItem({ id: 30, name: "Best Helm" });
  resetPlanner([helm]);
  state.upgradeOptions = [];
  const view = gearPlanView();
  assert.ok(view);
  assert.equal(view.hasPicks, false);
  assert.equal(view.hasUpgrades, false);
  assert.equal(view.cost, null);
  assert.deepEqual(view.groups, []);
  state.upgradeOptions = [optionsWithBest("HEAD", helm)];
  assert.equal(gearPlanView()?.hasUpgrades, true);
});

test("the gear plan puts Craft all only under the craft group, adds up the cost and compares it with your gold", function gearPlanGroups() {
  const bracers = sampleItem({ id: 14, name: "Crafted Bracers", slot: "WRIST", sources: [{ type: "craft", profession: "Leatherworking", recipeId: 1, reagents: [] }] });
  const gloves = sampleItem({ id: 13, name: "Vendor Gloves", slot: "HAND", sources: [{ type: "vendor", npcId: 6, npc: "Trader", zone: "Tanaris", price: 5000 }] });
  const { character, snapshot } = resetPlanner([bracers, gloves]);
  useRecipes([trainerRecipe(1, "Leatherworking")]);
  state.tsm = tsmPrices({});
  snapshot.money = 3000;
  togglePick("WRIST", bracers);
  togglePick("HANDS", gloves);
  const view = gearPlanView();
  assert.ok(view);
  assert.equal(view.snapshot, state.snapshots[character.slug]);
  assert.equal(view.hasPicks, true);
  assert.deepEqual(view.groups.map(function brief(group) { return [group.title, group.showsCraftAll, group.craftAll, group.entries.length]; }), [["Craft", true, "crafting.html#items=14:1", 1], ["Tanaris", false, "crafting.html#items=14:1", 1]]);
  assert.deepEqual(view.cost, { total: 5000, moneyWhenShort: 3000, hasUnpriced: false });
});

test("the play controls show nothing until the selected character has a save", function playControlsNeedSave() {
  resetPlanner([]);
  state.snapshots = {};
  assert.equal(playControlsView(), null);
});

test("the play controls show your gold, your gold limit and a spec choice only when there are two specs", function playControls() {
  const { character, snapshot } = resetPlanner([]);
  snapshot.money = 12345;
  character.maxGoldPerUpgrade = 25;
  const view = playControlsView();
  assert.ok(view);
  assert.equal(view.money, 12345);
  assert.equal(view.goldLimit, "25");
  assert.equal(view.spec.label, "Feral (cat)");
  assert.equal(view.gearFor, null);
  assert.deepEqual(view.feralForm?.choices.map(function valueOf(choice) { return choice.value; }), ["cat", "bear"]);
  assert.equal(view.playstyle.choices.length > 0, true);
  delete snapshot.money;
  character.maxGoldPerUpgrade = null;
  snapshot.talentSpecs = ["druid-feral-cat", "druid-restoration"];
  const twoSpecs = playControlsView();
  assert.ok(twoSpecs);
  assert.equal(twoSpecs.money, null);
  assert.equal(twoSpecs.goldLimit, "");
  assert.deepEqual(twoSpecs.gearFor?.choices.map(function valueOf(choice) { return choice.value; }), ["druid-feral-cat", "druid-restoration"]);
});

test("split talents offer each close tree by name, two talent groups say which is main and off, and the choice keeps the spec", function specChoices() {
  const { character, snapshot } = resetPlanner([]);
  function labels(): string[] {
    return (playControlsView()?.gearFor?.choices || []).map(function labelOf(choice) { return choice.label; });
  }
  snapshot.talentSpecs = ["druid-feral-cat", "druid-balance"];
  assert.deepEqual(labels(), ["Feral (cat)", "Balance"]);
  assert.equal(playControlsView()?.gearFor?.selected, "druid-feral-cat");
  character.gearFor = "off";
  chooseGearFor("druid-balance");
  assert.equal(character.spec, "druid-balance");
  assert.equal(character.gearFor, undefined);
  assert.equal(playControlsView()?.gearFor?.selected, "druid-balance");
  snapshot.talentSpecs = ["druid-feral-cat", "druid-balance", "druid-restoration"];
  snapshot.offTalentSpecs = ["druid-restoration"];
  character.feralForm = "bear";
  assert.deepEqual(labels(), ["Main: Feral (bear)", "Main: Balance", "Off: Restoration"]);
  assert.deepEqual(playControlsView()?.gearFor?.choices.map(function valueOf(choice) { return choice.value; }), ["druid-feral-cat", "druid-balance", "druid-restoration"]);
});

test("the character header is the selected character's, and missing until it has a save", function headerOfSelected() {
  const { character, snapshot } = resetPlanner([]);
  const view = gearPageView();
  assert.ok(view.header);
  assert.equal(view.header.name, "Test Hero");
  assert.deepEqual(view.header, characterHeader(character, snapshot));
  assert.equal(view.isLoaded, true);
  assert.equal(view.isWaiting, false);
  state.snapshots = {};
  const waiting = gearPageView();
  assert.equal(waiting.header, null);
  assert.equal(waiting.isLoaded, false);
  assert.equal(waiting.isWaiting, true);
});

test("the gear page shows how many levels ahead upgrades count", function lookaheadLevels() {
  resetPlanner([]);
  state.settings.lookaheadLevels = 5;
  assert.equal(gearPageView().lookahead, "5");
});

test("the top bar lists your characters, and asks for the WoW folder only before there are any and it is connected", function topBarControls() {
  resetPlanner([]);
  state.wowFolderConnected = false;
  const view = topBarControlsView();
  assert.deepEqual(view.options, [{ slug: "test-hero", name: "Test Hero" }]);
  assert.equal(view.selectedSlug, "test-hero");
  assert.equal(view.hasNoCharacters, false);
  assert.equal(view.needsFolder, false);
  state.snapshots = {};
  const empty = topBarControlsView();
  assert.deepEqual(empty.options, []);
  assert.equal(empty.hasNoCharacters, true);
  assert.equal(empty.needsFolder, true);
  state.wowFolderConnected = true;
  assert.equal(topBarControlsView().needsFolder, false);
  state.wowFolderConnected = false;
});

test("the crafting page offers each ruleset and faction your characters play, and hides the choice when there is only one", function folderTopControls() {
  const { snapshot } = resetPlanner([]);
  snapshot.faction = "Horde";
  state.wowFolderConnected = true;
  const view = folderTopControlsView(true);
  assert.deepEqual(view.options, [{ key: "Normal|Horde", label: "Normal · Horde" }]);
  assert.equal(view.selected, "Normal|Horde");
  assert.equal(view.hidesScope, true);
  assert.equal(view.isConnected, true);
  state.settings.characters.push({ slug: "other", displayName: "Other" });
  state.snapshots.other = { level: 20, className: "Mage", factionType: "ALLIANCE", faction: "Alliance", ruleset: "PvP", equipment: {}, professions: [], reputations: {} };
  const two = folderTopControlsView(true);
  assert.deepEqual(two.options.map(function keyOf(option) { return option.key; }), ["Normal|Horde", "PvP|Alliance"]);
  assert.equal(two.hidesScope, false);
  state.wowFolderConnected = false;
  assert.equal(folderTopControlsView(true).isConnected, false);
});

test("the professions page never offers another ruleset and faction: a plan uses the selected character's auction house", function noScopeChoiceForPlans() {
  const { snapshot } = resetPlanner([]);
  snapshot.faction = "Horde";
  state.settings.characters.push({ slug: "other", displayName: "Other" });
  state.snapshots.other = { level: 20, className: "Mage", factionType: "ALLIANCE", faction: "Alliance", ruleset: "PvP", equipment: {}, professions: [], reputations: {} };
  assert.equal(folderTopControlsView(false).hidesScope, true);
});

test("a tooltip joins its classes and gives each line its own class, icon and coloured name", function tooltipView() {
  const view = comparisonTooltipView({ title: "Best Helm", titleClass: "quality-rare", subtitle: "Head · Leather", lines: [{ text: "+5 Agility", className: "tooltip-better" }, { text: " knows it", className: "", iconUrl: "druid.png", name: "Mira", nameClass: "class-name-druid" }] }, "tooltip-comparison");
  assert.equal(view.classes, "tooltip tooltip-comparison");
  assert.equal(view.titleClasses, "tooltip-title quality-rare");
  assert.deepEqual(view.lines, [
    { key: 0, classes: "tooltip-line tooltip-better", text: "+5 Agility", iconUrl: "", name: "", nameClass: "" },
    { key: 1, classes: "tooltip-line ", text: " knows it", iconUrl: "druid.png", name: "Mira", nameClass: "class-name-druid" }
  ]);
  assert.equal(comparisonTooltipView({ title: "Head", titleClass: "", subtitle: "Empty", lines: [] }, "").classes, "tooltip");
});

test("not interested lists skipped dungeons, then hidden items, and each one can be brought back", function hiddenEntriesList() {
  const helm = sampleItem({ id: 100, name: "Big Helm" });
  const { character } = resetPlanner([helm], { skippedDungeons: ["Zul'Farrak"], hiddenItemIds: [100, 999] });
  const view = notInterestedView();
  assert.equal(view.hasEntries, true);
  const entries = view.entries;
  assert.deepEqual(entries.map(function brief(entry) { return [entry.key, entry.label, entry.item && entry.item.name]; }), [
    ["dungeon-Zul'Farrak", "Zul'Farrak (dungeon)", null],
    ["item-100", "Item 100", "Big Helm"],
    ["item-999", "Item 999", null]
  ]);
  entries[1].restore();
  assert.deepEqual(character.hiddenItemIds, [999]);
  entries[0].restore();
  assert.deepEqual(character.skippedDungeons, []);
});

test("not interested is empty without a selected character", function hiddenEntriesWithoutCharacter() {
  resetPlanner([], { hiddenItemIds: [5] });
  state.settings.selectedCharacterSlug = "nobody";
  assert.deepEqual(notInterestedView(), { entries: [], hasEntries: false });
});

test("an item icon falls back to the question mark once its own icon failed to load", function iconFallback() {
  const axe = sampleItem({ icon: 132392 });
  assert.equal(itemIconUrl(axe, ""), ICONS + "132392.jpg");
  assert.equal(itemIconUrl(axe, ICONS + "132392.jpg"), ICONS + "134400.jpg");
  assert.equal(itemIconUrl(axe, ICONS + "other.jpg"), ICONS + "132392.jpg");
});

test("money is shown exact, or rounded when short", function shownMoney() {
  assert.equal(shownCopperOf(1234.4, false), 1234);
  assert.equal(shownCopperOf(1234.4, undefined), 1234);
  assert.equal(shownCopperOf(1234567, true), 1230000);
  assert.equal(shownCopperOf(-1234567, true), -1230000);
});

test("money shows its nonzero coins, and a lone copper coin for nothing", function moneyCoinParts() {
  assert.deepEqual(moneyAmountView(1230000, false).coins, [{ coin: "gold", value: 123, classes: "coin coin-gold" }]);
  assert.deepEqual(moneyAmountView(-10005, false).coins, [{ coin: "gold", value: 1, classes: "coin coin-gold" }, { coin: "copper", value: 5, classes: "coin coin-copper" }]);
  assert.equal(moneyAmountView(-10005, false).isNegative, true);
  assert.deepEqual(moneyAmountView(12345, false).coins, [{ coin: "gold", value: 1, classes: "coin coin-gold" }, { coin: "silver", value: 23, classes: "coin coin-silver" }, { coin: "copper", value: 45, classes: "coin coin-copper" }]);
  assert.deepEqual(moneyAmountView(0, false).coins, [{ coin: "copper", value: 0, classes: "coin coin-copper" }]);
  assert.equal(moneyAmountView(0, false).isNegative, false);
});

test("money reads out exactly, and a rounded amount shows the exact one on hover", function exactMoney() {
  assert.equal(moneyAmountView(-12345.4, false).exact, "minus 1g 23s 45c");
  assert.equal(moneyAmountView(0, false).exact, "0c");
  assert.equal(moneyAmountView(1234567, true).exact, "123g 45s 67c");
  assert.equal(moneyAmountView(1234567, true).title, "123g 45s 67c");
  assert.equal(moneyAmountView(1234567, false).title, undefined);
  assert.equal(moneyAmountView(1230000, true).title, undefined);
});

test("a plan entry shows quest steps for a quest and a source line for owned, drop and vendor picks, and for a craft whose pattern you buy", function planEntrySources() {
  const quest: ItemSource = { type: "quest", questId: 100, quest: "Desert Quest", zone: "Tanaris" };
  assert.deepEqual(planEntryView(planEntryOf("quest", { source: quest })).quest, { questId: 100, name: "Desert Quest" });
  assert.equal(planEntryView(planEntryOf("quest")).quest, null);
  assert.equal(planEntryView(planEntryOf("drop", { source: dropSource("Raptor") })).quest, null);
  const drop = dropSource("Raptor");
  assert.equal(planEntryView(planEntryOf("drop", { source: drop })).sourceLine, drop);
  assert.equal(planEntryView(planEntryOf("owned", { source: drop })).sourceLine, drop);
  assert.equal(planEntryView(planEntryOf("vendor", { source: drop })).sourceLine, drop);
  assert.equal(planEntryView(planEntryOf("quest", { source: quest })).sourceLine, null);
  assert.equal(planEntryView(planEntryOf("craft", { source: drop })).sourceLine, null);
  const trained: CraftSource = { type: "craft", profession: "Leatherworking", recipeId: 1, reagents: [], learning: { way: "trainer", price: 100 } };
  assert.equal(planEntryView(planEntryOf("craft", { source: trained })).sourceLine, null);
  const favorPattern: CraftSource = { type: "craft", profession: "Leatherworking", recipeId: 1, reagents: [], learning: { way: "favor", price: 0, favor: 90 } };
  assert.equal(planEntryView(planEntryOf("craft", { source: favorPattern })).sourceLine, favorPattern);
});

test("a plan entry labels its price by where you buy it, and says when there is no price or way", function planEntryPrices() {
  assert.equal(planEntryView(planEntryOf("auction")).priceLabel, "Auction house: ");
  assert.equal(planEntryView(planEntryOf("craft")).priceLabel, "Craft it, about ");
  assert.equal(planEntryView(planEntryOf("vendor")).priceLabel, "Price: ");
  assert.equal(planEntryView(planEntryOf("quest")).priceLabel, "");
  assert.equal(planEntryView(planEntryOf("quest", { price: 160000 })).price, null, "a quest's Mats count in the plan's cost but get no line of their own");
  assert.equal(planEntryView(planEntryOf("craft")).unknownText, "Craft it (material prices unknown)");
  assert.equal(planEntryView(planEntryOf("craft", { price: 500 })).unknownText, "");
  assert.equal(planEntryView(planEntryOf("craft", { price: 500 })).price, 500);
  assert.equal(planEntryView(planEntryOf("unknown")).unknownText, "No known way to get it right now");
  assert.equal(planEntryView(planEntryOf("unknown")).price, null);
  assert.equal(planEntryView(planEntryOf("auction")).unknownText, "");
});

test("a plan entry you can't reach is marked", function planEntryClasses() {
  assert.equal(planEntryView(planEntryOf("drop")).classes, "plan-entry");
  assert.equal(planEntryView(planEntryOf("drop", { offPathNote: "Not on your path" })).classes, "plan-entry plan-entry-off-path");
});

test("a plan entry names its slot and offers to remove it", function planEntryLabels() {
  const view = planEntryView(planEntryOf("drop", { item: sampleItem({ name: "Desert Helm" }) }));
  assert.equal(view.slotText, " · Head");
  assert.equal(view.removeLabel, "Remove Desert Helm from your plan");
});

test("a doll slot's equipped tooltip shows the item, or the slot as empty", function equippedTooltip() {
  const helm = sampleItem({ id: 40, name: "Worn Helm" });
  const { character, snapshot } = resetPlanner([helm]);
  const head = slotOf("HEAD");
  const empty = paperDollSlotView(head, snapshot, character, null);
  assert.equal(empty.equipped, null);
  assert.deepEqual(empty.equippedTooltip, { title: head.label, titleClass: "", subtitle: "Empty", lines: [] });
  snapshot.equipment = { HEAD: helm };
  const worn = paperDollSlotView(head, snapshot, character, null);
  assert.equal(worn.equipped, helm);
  assert.equal(worn.equippedTooltip.title, "Worn Helm");
  assert.equal(worn.equippedTooltip.subtitle, head.label + " · Leather");
  assert.equal(worn.classes, "slot slot-left");
});

test("a doll slot compares with your first pick, else with the best upgrade", function slotPickAndUpgrade() {
  const helm = sampleItem({ id: 41, name: "Picked Helm" });
  const otherHelm = sampleItem({ id: 42, name: "Second Helm" });
  const bestHelm = sampleItem({ id: 43, name: "Best Helm" });
  const { character, snapshot } = resetPlanner([helm, otherHelm, bestHelm]);
  const head = slotOf("HEAD");
  const options = optionsWithBest("HEAD", bestHelm);
  const nothing = paperDollSlotView(head, snapshot, character, null);
  assert.equal(nothing.isPicked, false);
  assert.equal(nothing.upgrade, null);
  const best = paperDollSlotView(head, snapshot, character, options).upgrade;
  assert.equal(best?.label, "Best upgrade");
  assert.equal(best?.tooltip.title, "Best Helm");
  togglePick("HEAD", helm);
  togglePick("HEAD", otherHelm);
  const inPlan = paperDollSlotView(head, snapshot, character, options);
  assert.equal(inPlan.isPicked, true);
  assert.equal(inPlan.upgrade?.label, "In your plan");
  assert.equal(inPlan.upgrade?.tooltip.title, "Picked Helm");
});

test("an empty doll slot shows its pick, else its best upgrade, faded", function ghostItems() {
  const worn = sampleItem({ id: 44, name: "Worn Helm" });
  const picked = sampleItem({ id: 45, name: "Picked Helm" });
  const best = sampleItem({ id: 46, name: "Best Helm" });
  const { character, snapshot } = resetPlanner([worn, picked, best]);
  const head = slotOf("HEAD");
  const options = optionsWithBest("HEAD", best);
  assert.equal(paperDollSlotView(head, snapshot, character, options).ghost, best);
  assert.equal(paperDollSlotView(head, snapshot, character, null).ghost, null);
  togglePick("HEAD", picked);
  assert.equal(paperDollSlotView(head, snapshot, character, options).ghost?.name, "Picked Helm");
  snapshot.equipment = { HEAD: worn };
  assert.equal(paperDollSlotView(head, snapshot, character, options).ghost, null);
});

test("a doll slot badges only a gain, and links to its upgrades when it has any", function slotBadgeAndLink() {
  const best = sampleItem({ id: 47, name: "Best Helm" });
  const { character, snapshot } = resetPlanner([best]);
  const head = slotOf("HEAD");
  const options = optionsWithBest("HEAD", best);
  const empty = paperDollSlotView(head, snapshot, character, null);
  assert.equal(empty.badge, "");
  assert.equal(empty.href, undefined);
  const noGain = paperDollSlotView(head, snapshot, character, options);
  assert.equal(noGain.badge, "");
  assert.equal(noGain.href, "#upgrade-HEAD");
  assert.equal(paperDollSlotView(head, snapshot, character, optionsWithBest("HEAD", best, 12)).badge, "+100%");
});

test("a doll slot's label says what you wear, the best gain and your pick", function slotLabels() {
  const worn = sampleItem({ id: 48, name: "Worn Helm" });
  const picked = sampleItem({ id: 49, name: "Picked Helm" });
  const best = sampleItem({ id: 53, name: "Best Helm" });
  const { character, snapshot } = resetPlanner([worn, picked, best]);
  const head = slotOf("HEAD");
  const options = optionsWithBest("HEAD", best, 10);
  assert.equal(paperDollSlotView(head, snapshot, character, null).label, "Head: empty");
  snapshot.equipment = { HEAD: worn };
  assert.equal(paperDollSlotView(head, snapshot, character, options).label, "Head: Worn Helm. Best upgrade +100%");
  togglePick("HEAD", picked);
  assert.equal(paperDollSlotView(head, snapshot, character, options).label, "Head: Worn Helm. Best upgrade +100%. In your plan: Picked Helm");
});

test("in either list a doll slot with a pick links only to a row that list has", function pickedSlotLinks() {
  const small = sampleItem({ id: 47, name: "Small Helm" });
  const gone = sampleItem({ id: 48, name: "Lost Boots", slot: "FEET", binding: "ON_ACQUIRE" });
  const { character, snapshot } = resetPlanner([small, gone]);
  state.questie = questieDetails({});
  togglePick("HEAD", small);
  togglePick("FEET", gone);
  function linkOf(slotKey: string, options: UpgradeOptions | null): string | undefined {
    return paperDollSlotView(slotOf(slotKey), snapshot, character, options).href;
  }
  function anchors(): string[] {
    return priorityListView()?.entries.flatMap(function anchorOf(entry) { return priorityEntryView(entry.options, snapshot).single?.anchor || []; }) || [];
  }
  state.upgradeOptions = [];
  assert.deepEqual(anchors(), ["upgrade-FEET"], "a pick you can't reach has a row, one that's no upgrade now doesn't");
  assert.equal(linkOf("HEAD", null), undefined);
  assert.equal(linkOf("FEET", null), "#upgrade-FEET");
  chooseGearList("buys");
  try {
    assert.equal(linkOf("HEAD", null), undefined);
    assert.equal(linkOf("FEET", null), undefined);
    assert.equal(linkOf("HEAD", optionsWithBest("HEAD", small)), "#upgrade-HEAD");
  } finally {
    chooseGearList("upgrades");
  }
});

test("only a pick you can't reach says why", function offPathNotes() {
  const helm = sampleItem({ id: 50, name: "Lost Helm", sources: [{ type: "vendor", npcId: 7, npc: "Helm Seller", zone: "Tanaris" }] });
  const { character, snapshot } = resetPlanner([helm]);
  const head = slotOf("HEAD");
  const best = upgradeOptionView("best", candidateOf(helm), character, snapshot, head);
  assert.equal(best.notes, null);
  assert.equal(best.isOffPath, false);
  const offPath = upgradeOptionView("offPath", candidateOf(helm), character, snapshot, head);
  assert.equal(offPath.notes?.offPath, "Not on your path");
  assert.equal(offPath.isOffPath, true);
});

test("a row names the dungeon an item comes from, but not once you have it", function ownedItemHasNoPlaceBadge() {
  const gloves = sampleItem({ id: 53, name: "Dungeon Gloves", slot: "HAND", sources: [{ type: "drop", npcId: 9, npc: "Troll Boss", zone: "Zul'Farrak" }] });
  const { character, snapshot, state } = resetPlanner([gloves]);
  snapshot.faction = "Horde";
  const candidate = candidateOf(gloves, { routeLeg: { zone: "Zul'Farrak", fromLevel: 44, toLevel: 60, anywhere: true } });
  assert.equal(upgradeOptionView("best", candidate, character, snapshot, slotOf("HANDS")).notes?.badge?.text, "Dungeon: Zul'Farrak, from level 44");
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 53: 1 } })]);
  assert.equal(upgradeOptionView("best", candidate, character, snapshot, slotOf("HANDS")).notes, null);
});

test("a random-suffix upgrade names its suffix", function suffixNames() {
  const cloak = sampleItem({ id: 51, name: "Wild Cloak", slot: "CLOAK" });
  const { character, snapshot } = resetPlanner([cloak]);
  const back = slotOf("BACK");
  assert.equal(upgradeOptionView("best", candidateOf(cloak), character, snapshot, back).suffixName, "");
  const tiger = itemWithSuffix(cloak, { name: "of the Tiger", bonusId: 1, stats: { AGILITY: 3 } });
  assert.equal(upgradeOptionView("best", candidateOf(tiger), character, snapshot, back).suffixName, "of the Tiger");
});

test("an upgrade shows two sources, the one that counts first, in the plan's order: what you have, a free one on your path, then your quest log", function sourceRows() {
  const far: ItemSource = { type: "quest", questId: 801, quest: "Far Errand", zone: "Winterspring" };
  const frost: ItemSource = { type: "quest", questId: 802, quest: "Frost Errand", zone: "Winterspring" };
  const sand: ItemSource = { type: "quest", questId: 803, quest: "Sand Quest", zone: "Tanaris" };
  const helm = sampleItem({ id: 54, name: "Quest Helm", sources: [far, frost, sand] });
  const { character, snapshot } = resetPlanner([helm]);
  const head = slotOf("HEAD");
  function shown(): ItemSource[] {
    forgetAllEntries();
    return upgradeOptionView("best", candidateOf(helm), character, snapshot, head).shownSources.map(function sourceOf(row) { return row.source; });
  }
  assert.deepEqual(shown(), [far, frost]);
  character.route = { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 48 }] };
  assert.deepEqual(shown(), [sand, far]);
  snapshot.questLog = [{ questId: 802, complete: false }];
  assert.deepEqual(shown(), [sand, frost]);
  character.route = { startLevel: null, legs: [] };
  assert.deepEqual(shown(), [frost, far]);
});

test("the list says it's empty only once a connected folder has been read", function emptyOnlyAfterRead() {
  const { state } = resetPlanner([]);
  state.upgradeOptions = [];
  state.wowFolderConnected = false;
  assert.equal(priorityListView()?.isEmpty, true);
  state.wowFolderConnected = true;
  state.folderRead = false;
  assert.equal(priorityListView()?.isEmpty, false);
  state.folderRead = true;
  assert.equal(priorityListView()?.isEmpty, true);
  state.wowFolderConnected = false;
});

test("an upgrade's prices are per unit of the active spec", function optionPriceList() {
  const legs = sampleItem({ id: 114, name: "Market Legs", slot: "LEGS" });
  const { character, snapshot } = resetPlanner([legs]);
  state.tsm = tsmPrices({ prices: { 114: listed(50000) } });
  const prices = upgradeOptionView("best", candidateOf(legs, { gain: 10 }), character, snapshot, slotOf("LEGS")).prices;
  assert.deepEqual(prices.map(function brief(price) { return [price.label, price.copper, price.title]; }), [["AH", 50000, "About 50s per attack power"]]);
});

test("an upgrade a vendor sells shows the vendor's lowest price, also without auction prices", function vendorPriceOnRow() {
  const cloak = sampleItem({ id: 115, name: "Shop Legs", slot: "LEGS", sources: [
    { type: "vendor", npcId: 8, npc: "Tailor", zone: "Orgrimmar", price: 60000 },
    { type: "vendor", npcId: 9, npc: "Other Tailor", zone: "Tanaris", price: 50000 }
  ] });
  const { character, snapshot } = resetPlanner([cloak]);
  const prices = upgradeOptionView("best", candidateOf(cloak, { gain: 10 }), character, snapshot, slotOf("LEGS")).prices;
  assert.deepEqual(prices.map(function brief(price) { return [price.label, price.copper]; }), [["Vendor", 50000]]);
});

test("an upgrade that costs more than your gold says how much you have", function goldShortWarnings() {
  const ring = sampleItem({ id: 7552, name: "Falcon's Hook", slot: "FINGER" });
  const { character, snapshot } = resetPlanner([ring]);
  const finger = slotOf("FINGER_1");
  state.tsm = tsmPrices({ prices: { 7552: { buyNow: 9000, listed: 18, usual: 5581 } } });
  forgetAllEntries();
  assert.equal(upgradeOptionView("best", candidateOf(ring), character, snapshot, finger).goldShortText, "");
  snapshot.money = 8000;
  forgetAllEntries();
  assert.equal(upgradeOptionView("best", candidateOf(ring), character, snapshot, finger).goldShortText, "More than the 80s you have");
});

test("an upgrade row is marked off path before picked, and its button removes, shows the tick or adds", function rowStates() {
  const mace = sampleItem({ id: 52, name: "Taran Icebreaker" });
  const { character } = resetPlanner([mace]);
  assert.deepEqual(upgradeOptionPickView("quicker", mace, character, "MAIN_HAND"), { rowClass: "upgrade-option", picked: false, button: { icon: "plus", label: "Add Taran Icebreaker to your plan" } });
  assert.deepEqual(upgradeOptionPickView("onTheWay", mace, character, "MAIN_HAND").button, { icon: "plus", label: "Add Taran Icebreaker to your plan" });
  togglePick("MAIN_HAND", mace);
  assert.deepEqual(upgradeOptionPickView("offPath", mace, character, "MAIN_HAND"), { rowClass: "upgrade-option is-off-path", picked: true, button: { icon: "remove", label: "Remove Taran Icebreaker from your plan" } });
  assert.deepEqual(upgradeOptionPickView("best", mace, character, "MAIN_HAND"), { rowClass: "upgrade-option is-picked", picked: true, button: { icon: "check", label: "Taran Icebreaker is in your plan" } });
});

test("an upgrade offers to skip each dungeon whose skipping would change something, and skipping it is remembered", function dungeonSkippers() {
  const ring = sampleItem({ id: 170, name: "Jeweled Ring", slot: "FINGER", itemSubclass: "Miscellaneous", binding: "", stats: { AGILITY: 6 } });
  const { character, snapshot } = resetPlanner([ring]);
  snapshot.faction = "Horde";
  state.questie = questieDetails({ items: { 170: questieItem([{ type: "drop", npcId: 1763, npc: "Gilnid", zone: "The Deadmines" }]) } });
  const view = upgradeOptionView("best", candidateOf(ring), character, snapshot, slotOf("FINGER_1"));
  assert.equal(view.notInterestedLabel, "Not interested in Jeweled Ring");
  assert.deepEqual(view.skippers.map(function brief(skipper) { return [skipper.name, skipper.label]; }), [["The Deadmines", "Skip The Deadmines"]]);
  view.skippers[0].skip();
  assert.deepEqual(character.skippedDungeons, ["The Deadmines"]);
});

test("in Dungeons mode with a dungeon path, only the path's dungeons offer a skip", function pathDungeonSkippers() {
  const ring = sampleItem({ id: 171, name: "Twin Ring", slot: "FINGER", itemSubclass: "Miscellaneous", binding: "", stats: { AGILITY: 6 } });
  const { character, snapshot } = resetPlanner([ring], { playstyle: "dungeons", route: { startLevel: 22, legs: [{ zone: "Wailing Caverns", toLevel: 24 }] } });
  snapshot.level = 22;
  state.questie = questieDetails({ items: { 171: questieItem([{ type: "drop", npcId: 3914, npc: "Rethilgore", zone: "Shadowfang Keep" }, { type: "drop", npcId: 3671, npc: "Lady Anacondra", zone: "Wailing Caverns" }]) } });
  function skipperNames(): string[] {
    return upgradeOptionView("best", candidateOf(ring), character, snapshot, slotOf("FINGER_1")).skippers.map(function nameOf(skipper) { return skipper.name; });
  }
  assert.deepEqual(skipperNames(), ["Wailing Caverns"]);
  character.playstyle = "questing";
  assert.deepEqual(skipperNames().sort(), ["Shadowfang Keep", "Wailing Caverns"]);
});

const DUST = 10;
const ESSENCE = 11;
const AGILITY_ENCHANT = 5;
const SCOPE_ENCHANT = 33;

function useEnchants(): void {
  window.FOREVER_CRAFTING_ITEMS = { [DUST]: { name: "Strange Dust", quality: "COMMON", icon: null }, [ESSENCE]: { name: "Lesser Magic Essence", quality: "UNCOMMON", icon: null } };
  window.FOREVER_ENCHANTS = {
    effects: { [AGILITY_ENCHANT]: { text: "Agility +7", stats: { AGILITY: 7 } }, [SCOPE_ENCHANT]: { text: "Scope (+3 Damage)", weaponDamage: 3 } },
    recipes: { 101: [AGILITY_ENCHANT, 0] },
    items: { 4407: { enchant: SCOPE_ENCHANT, fits: 1, requiredLevel: 0 } },
    fits: [[{ slots: ["CLOAK", "HAND"] }], [{ slots: ["RANGEDRIGHT"], subclasses: ["Gun"] }]]
  };
}

function agilityBy(maker: EnchantMaker): EnchantChoice {
  return { enchantId: AGILITY_ENCHANT, isKit: false, name: "Agility +7", maker: maker, cost: 700, materials: [{ id: DUST, quantity: 2 }, { id: ESSENCE, quantity: 1 }] };
}

function scopeBy(maker: EnchantMaker): EnchantChoice {
  return { enchantId: SCOPE_ENCHANT, isKit: true, name: "Accurate Scope", maker: maker, cost: 5000, materials: [] };
}

function buyOf(item: Item, buy: Partial<BuyDetails>, fields?: Partial<Candidate>): BuyCandidate {
  const details: BuyDetails = Object.assign({ enchant: null, itemCost: 49900, wornUntil: 60, anySuffix: false, worn: false, source: null }, buy);
  return Object.assign(candidateOf(item, fields), { buy: details });
}

function buyOptions(slotKey: string, candidate: Candidate): UpgradeOptions {
  return { slotDefinition: slotOf(slotKey), best: candidate, quicker: null, onTheWay: null, priority: candidate.gain };
}

function testCloak(): Item {
  return sampleItem({ id: 60, name: "Sentry Cloak", slot: "CLOAK", itemSubclass: "Cloth", stats: { AGILITY: 5 } });
}

function showBuys(rows: UpgradeOptions[]): void {
  state.upgradeOptions = rows;
  state.upgradesBySlot = {};
  for (const row of rows) {
    const slotKey = row.slotDefinition.key;
    state.upgradesBySlot[slotKey] = state.upgradesBySlot[slotKey] || row;
  }
}

test("the buy list groups its rows by the level to wear them from, and the character pane jumps to a slot's first row", function buyListRows() {
  const cloak = testCloak();
  const ring = sampleItem({ id: 61, name: "Plain Ring", slot: "FINGER" });
  const { character, snapshot } = resetPlanner([cloak, ring]);
  snapshot.level = 20;
  showBuys([
    buyOptions("BACK", buyOf(cloak, {}, { availableLevel: 20, gain: 5 })),
    buyOptions("FINGER_1", buyOf(ring, {}, { availableLevel: 20, gain: 2 })),
    buyOptions("FINGER_2", buyOf(ring, {}, { availableLevel: 23, gain: 9 })),
    buyOptions("BACK", buyOf(cloak, {}, { availableLevel: 25, gain: 8 })),
    buyOptions("HEAD", candidateOf(sampleItem({})))
  ]);
  const view = buyListView();
  assert.ok(view);
  assert.equal(view.character.slug, character.slug);
  assert.equal(view.snapshot, state.snapshots[character.slug]);
  assert.deepEqual(view.levels.map(function rowsOf(group) { return [group.title, group.entries.map(function anchorOf(entry) { return [entry.key, entry.anchor]; })]; }), [
    ["Now", [["BACK:20", "upgrade-BACK"], ["FINGER_1:20", "upgrade-FINGER_1"]]],
    ["Wait for level 23", [["FINGER_2:23", "upgrade-FINGER_2"]]],
    ["Wait for level 25", [["BACK:25", undefined]]]
  ]);
  assert.equal(view.isEmpty, false);
  state.upgradeOptions = [];
  assert.equal(buyListView()?.isEmpty, true);
  state.wowFolderConnected = true;
  state.folderRead = false;
  assert.equal(buyListView()?.isEmpty, false, "not before the folder has been read");
  state.folderRead = true;
  assert.equal(buyListView()?.isEmpty, true);
  state.wowFolderConnected = false;
  state.snapshots = {};
  assert.equal(buyListView(), null);
});

test("the line above the list says how its rows go into the plan", function addingHints() {
  resetPlanner([]);
  assert.equal(gearListView().hint, "Click one to add it to your plan.");
  chooseGearList("buys");
  assert.equal(gearListView().hint, "Click + to add one to your plan.", "a click on gear you wear does nothing");
  chooseGearList("upgrades");
});

test("a planned enchant nobody can make now is named as its row named it: a kit or scope by its item", function namesUnmadeEnchants() {
  resetPlanner([]);
  useEnchants();
  window.FOREVER_CRAFTING_ITEMS[4407] = { name: "Accurate Scope", quality: "COMMON", icon: null };
  function namedAs(enchantId: number): string | undefined {
    return planEntryView(planEntryOf("auction", { enchant: { enchantId: enchantId, choice: null } })).enchant?.text;
  }
  assert.equal(namedAs(SCOPE_ENCHANT), "+ Accurate Scope");
  assert.equal(namedAs(AGILITY_ENCHANT), "+ Agility +7");
});

test("the list says to enchant before wearing only when another of your characters casts an enchant, not for a scope it can mail", function mailingNote() {
  const cloak = testCloak();
  resetPlanner([cloak]);
  useEnchants();
  function needsMailing(enchant: EnchantChoice | null): boolean | undefined {
    state.upgradeOptions = [buyOptions("BACK", buyOf(cloak, { enchant: enchant }))];
    return buyListView()?.needsMailing;
  }
  assert.equal(needsMailing(null), false);
  assert.equal(needsMailing(agilityBy({ kind: "self" })), false);
  assert.equal(needsMailing(agilityBy({ kind: "other" })), false);
  assert.equal(needsMailing(agilityBy({ kind: "alt", name: "Mira" })), true);
  assert.equal(needsMailing(scopeBy({ kind: "alt", name: "Mira" })), false);
  assert.equal(needsMailing(scopeBy({ kind: "owned", source: { type: "owned", place: "bank", holder: "Mira" }, worth: 5000 })), false);
});

test("a buy row says which enchant to get and who makes it, or that the slot takes none", function enchantLines() {
  const cloak = testCloak();
  const ring = sampleItem({ id: 61, name: "Plain Ring", slot: "FINGER" });
  const { character, snapshot } = resetPlanner([cloak, ring]);
  useEnchants();
  function linesOf(enchant: EnchantChoice | null): string[] {
    return buyRowView(buyOf(cloak, { enchant: enchant }), character, snapshot, slotOf("BACK")).lines;
  }
  assert.deepEqual(linesOf(agilityBy({ kind: "self" })), ["+ Agility +7, you can make it"]);
  assert.deepEqual(linesOf(agilityBy({ kind: "alt", name: "Mira" })), ["+ Agility +7, by Mira"]);
  assert.deepEqual(linesOf(agilityBy({ kind: "other" })), ["+ Agility +7, by another enchanter"]);
  assert.deepEqual(linesOf(scopeBy({ kind: "auction" })), ["+ Accurate Scope"]);
  assert.deepEqual(linesOf(null), []);
  assert.deepEqual(buyRowView(buyOf(ring, {}), character, snapshot, slotOf("FINGER_1")).lines, ["No enchant to buy or make for this slot"]);
});

test("a kit or scope you have says where it is and costs nothing, in the list and in the plan", function ownScopes() {
  const cloak = testCloak();
  const { character, snapshot } = resetPlanner([cloak]);
  useEnchants();
  const back = slotOf("BACK");
  const inBank: ItemSource = { type: "owned", place: "bank" };
  const own: EnchantChoice = Object.assign(scopeBy({ kind: "owned", source: inBank, worth: 5000 }), { cost: 0 });
  const onMira: EnchantChoice = Object.assign(scopeBy({ kind: "owned", source: { type: "owned", place: "bags", holder: "Mira" }, worth: 5000 }), { cost: 0 });
  const bought = buyRowView(buyOf(cloak, { enchant: own }), character, snapshot, back);
  assert.deepEqual(bought.lines, ["+ Accurate Scope, in your bank"]);
  assert.deepEqual(bought.cost, { text: "", copper: 49900, enchantCopper: null, materials: undefined, goldShortText: "" });
  assert.deepEqual(buyRowView(buyOf(cloak, { enchant: onMira }), character, snapshot, back).lines, ["+ Accurate Scope, on Mira, in the bags: mail it"]);
  const yours = buyRowView(buyOf(cloak, { itemCost: null, source: inBank, enchant: own }), character, snapshot, back);
  assert.deepEqual([yours.lines, yours.cost.text, yours.cost.enchantCopper], [["+ Accurate Scope, in your bank", "You have it, in your bank"], "Yours", null]);
  const worn = buyRowView(buyOf(cloak, { worn: true, itemCost: null, enchant: own }), character, snapshot, back);
  assert.deepEqual([worn.lines, worn.cost.text, worn.cost.enchantCopper], [["+ Accurate Scope, in your bank", "You wear it"], "Yours", null]);
  assert.deepEqual(planEntryView(planEntryOf("auction", { enchant: { enchantId: SCOPE_ENCHANT, choice: own } })).enchant, { text: "+ Accurate Scope, in your bank", price: null, materials: undefined });
});

test("a buy row's Not interested button names its item, with its suffix", function buyRowHideLabel() {
  const cloak = testCloak();
  const { character, snapshot } = resetPlanner([cloak]);
  assert.equal(buyRowView(buyOf(cloak, {}), character, snapshot, slotOf("BACK")).notInterestedLabel, "Not interested in Sentry Cloak");
  const tiger = itemWithSuffix(cloak, { name: "of the Tiger", bonusId: 1, stats: { AGILITY: 3 } });
  assert.equal(buyRowView(buyOf(tiger, {}), character, snapshot, slotOf("BACK")).notInterestedLabel, "Not interested in Sentry Cloak of the Tiger");
});

test("a buy row says from which level to which you wear it", function wearLevels() {
  const cloak = testCloak();
  const { character, snapshot } = resetPlanner([cloak]);
  snapshot.level = 20;
  function wearOf(availableLevel: number, wornUntil: number): string {
    return buyRowView(buyOf(cloak, { wornUntil: wornUntil }, { availableLevel: availableLevel }), character, snapshot, slotOf("BACK")).wear;
  }
  assert.equal(wearOf(18, 28), "Now to 28");
  assert.equal(wearOf(20, 28), "Now to 28");
  assert.equal(wearOf(22, 27), "22 to 27");
  assert.equal(wearOf(20, 60), "Now to 60");
  assert.equal(wearOf(22, 60), "22 to 60");
  assert.equal(wearOf(22, 21), "22");
  snapshot.level = 60;
  assert.equal(wearOf(55, 60), "Now");
});

test("a buy row's cost is the item's price, from the cheapest version for a random suffix, with the enchant's and its materials", function buyCosts() {
  const cloak = testCloak();
  const { character, snapshot } = resetPlanner([cloak]);
  useEnchants();
  const back = slotOf("BACK");
  assert.deepEqual(buyRowView(buyOf(cloak, { enchant: agilityBy({ kind: "self" }) }), character, snapshot, back).cost, { text: "", copper: 49900, enchantCopper: 700, materials: "2 Strange Dust, 1 Lesser Magic Essence", goldShortText: "" });
  assert.deepEqual(buyRowView(buyOf(cloak, { anySuffix: true, itemCost: 4500, enchant: scopeBy({ kind: "auction" }) }), character, snapshot, back).cost, { text: "from ", copper: 4500, enchantCopper: 5000, materials: undefined, goldShortText: "" });
  assert.deepEqual(buyRowView(buyOf(cloak, {}), character, snapshot, back).cost, { text: "", copper: 49900, enchantCopper: null, materials: undefined, goldShortText: "" });
});

test("a buy row warns when the item and its enchant together cost more than your gold", function goldShortTogether() {
  const cloak = testCloak();
  const { character, snapshot } = resetPlanner([cloak]);
  useEnchants();
  snapshot.money = 50000;
  const back = slotOf("BACK");
  assert.equal(buyRowView(buyOf(cloak, {}), character, snapshot, back).cost.goldShortText, "");
  assert.equal(buyRowView(buyOf(cloak, { enchant: agilityBy({ kind: "self" }) }), character, snapshot, back).cost.goldShortText, "More than the 5g you have");
});

test("gear you have says where it is and that it's yours", function ownedBuyRows() {
  const cloak = testCloak();
  const { character, snapshot } = resetPlanner([cloak]);
  useEnchants();
  const back = slotOf("BACK");
  const enchanted = withEnchant(cloak, AGILITY_ENCHANT);
  const inBank: ItemSource = { type: "owned", place: "bank" };
  const owned = buyRowView(buyOf(enchanted, { itemCost: null, source: inBank, enchant: agilityBy({ kind: "self" }) }), character, snapshot, back);
  assert.deepEqual(owned.lines, ["+ Agility +7, you can make it", "You have it, in your bank"]);
  assert.deepEqual([owned.cost.text, owned.cost.copper, owned.cost.enchantCopper], ["Yours", null, 700]);
  const onMira = buyOf(enchanted, { itemCost: null, source: { type: "owned", place: "bank", holder: "Mira" }, enchant: agilityBy({ kind: "self" }) });
  assert.deepEqual(buyRowView(onMira, character, snapshot, back).lines, ["+ Agility +7, you can make it", "On Mira, in the bank: mail it"]);
  assert.deepEqual(buyRowView(buyOf(enchanted, { itemCost: null, source: inBank }), character, snapshot, back).lines, ["Has Agility +7", "You have it, in your bank"], "it carries the enchant already");
  assert.deepEqual(buyRowView(buyOf(cloak, { itemCost: null, source: inBank }), character, snapshot, back).lines, ["You have it, in your bank"]);
});

test("an item a vendor sells or you can craft for less says where, with that price", function otherWaysToBuyRows() {
  const cloak = testCloak();
  const { character, snapshot } = resetPlanner([cloak]);
  useEnchants();
  snapshot.money = 5000;
  function rowFrom(source: ItemSource) {
    return buyRowView(buyOf(withEnchant(cloak, AGILITY_ENCHANT), { itemCost: 4400, source: source, enchant: agilityBy({ kind: "self" }) }), character, snapshot, slotOf("BACK"));
  }
  const atVendor = rowFrom({ type: "vendor", npcId: 8, npc: "Tailor", title: "Cloth Merchant", zone: "Orgrimmar", price: 4400 });
  assert.deepEqual(atVendor.lines, ["+ Agility +7, you can make it", "Vendor: Tailor, Cloth Merchant (Orgrimmar)"]);
  assert.deepEqual(atVendor.cost, { text: "", copper: 4400, enchantCopper: 700, materials: "2 Strange Dust, 1 Lesser Magic Essence", goldShortText: "More than the 50s you have" });
  assert.deepEqual(rowFrom({ type: "craft", profession: "Tailoring", recipeId: 34, reagents: [], learning: { way: "known", price: 0 } }).lines, ["+ Agility +7, you can make it", "Crafted: Tailoring"]);
});

test("gear you wear shows only its better enchant: no price of its own, no button and no notes", function wornBuyRow() {
  const cloak = testCloak();
  const { character, snapshot } = resetPlanner([cloak]);
  useEnchants();
  snapshot.level = 60;
  snapshot.equipment = { BACK: cloak };
  const worn = buyOf(withEnchant(cloak, AGILITY_ENCHANT), { worn: true, itemCost: null, enchant: agilityBy({ kind: "other" }) }, { gain: 7 });
  const view = buyRowView(worn, character, snapshot, slotOf("BACK"));
  assert.deepEqual(view.lines, ["+ Agility +7, by another enchanter", "You wear it"]);
  assert.deepEqual([view.cost.text, view.cost.copper, view.cost.enchantCopper], ["", null, 700]);
  assert.equal(view.notes, null);
  assert.ok(view.tooltip.lines.some(function saysGain(line) { return line.text === "+12 Agility (+7)"; }));
  assert.deepEqual(buyRowPickView(worn, character, "BACK"), { rowClass: "upgrade-option buy-row is-worn", picked: false, button: null });
  const slot = paperDollSlotView(slotOf("BACK"), snapshot, character, buyOptions("BACK", worn));
  assert.equal(slot.upgrade?.label, "Best enchant");
  assert.equal(slot.label, "Back: Sentry Cloak. Best enchant +50%");
  assert.equal(paperDollSlotView(slotOf("BACK"), snapshot, character, buyOptions("BACK", buyOf(cloak, {}, { gain: 7 }))).label, "Back: Sentry Cloak. Best upgrade +50%");
});

test("picking a buy row stores the item with its enchant, and the row shows the tick", function picksEnchantedRow() {
  const cloak = testCloak();
  const { character } = resetPlanner([cloak]);
  useEnchants();
  const candidate = buyOf(withEnchant(cloak, AGILITY_ENCHANT), { enchant: agilityBy({ kind: "self" }) });
  assert.deepEqual(buyRowPickView(candidate, character, "BACK"), { rowClass: "upgrade-option buy-row", picked: false, button: { icon: "plus", label: "Add Sentry Cloak to your plan" } });
  toggleBuy("BACK", candidate);
  assert.deepEqual(characterPlan(character), { BACK: [{ itemId: 60, enchantId: AGILITY_ENCHANT, toBuy: true }] });
  assert.deepEqual(buyRowPickView(candidate, character, "BACK"), { rowClass: "upgrade-option is-picked buy-row", picked: true, button: { icon: "check", label: "Sentry Cloak is in your plan" } });
});

test("a pick without the enchant its row suggests gets it with the +, and leaves the plan only when it has one", function givesPickItsEnchant() {
  const cloak = testCloak();
  const second = sampleItem({ id: 63, name: "Second Cloak", slot: "CLOAK" });
  const { character } = resetPlanner([cloak, second]);
  useEnchants();
  const plain = buyOf(cloak, {});
  const enchanted = buyOf(withEnchant(cloak, AGILITY_ENCHANT), { enchant: agilityBy({ kind: "self" }) });
  togglePick("BACK", cloak);
  togglePick("BACK", second);
  assert.equal(buyRowPickView(plain, character, "BACK").picked, true, "the row has no enchant to miss");
  assert.deepEqual(buyRowPickView(enchanted, character, "BACK"), { rowClass: "upgrade-option buy-row", picked: false, button: { icon: "plus", label: "Add the enchant for Sentry Cloak to your plan" } });
  toggleBuy("BACK", enchanted);
  assert.deepEqual(characterPlan(character), { BACK: [{ itemId: 60, enchantId: AGILITY_ENCHANT, toBuy: true }, { itemId: 63 }] });
  assert.equal(buyRowPickView(enchanted, character, "BACK").picked, true);
  toggleBuy("BACK", enchanted);
  assert.deepEqual(characterPlan(character), { BACK: [{ itemId: 63 }] });
  toggleBuy("BACK", enchanted);
  assert.deepEqual(characterPlan(character), { BACK: [{ itemId: 63 }, { itemId: 60, enchantId: AGILITY_ENCHANT, toBuy: true }] });
});

test("a pick planned with another enchant than its row suggests keeps it and its tick", function keepsPlannedEnchant() {
  const cloak = testCloak();
  const { character } = resetPlanner([cloak]);
  useEnchants();
  const enchanted = buyOf(withEnchant(cloak, AGILITY_ENCHANT), { enchant: agilityBy({ kind: "self" }) });
  character.plans = { "druid-feral-cat": { BACK: [{ itemId: 60, enchantId: 99 }] } };
  assert.equal(buyRowPickView(enchanted, character, "BACK").picked, true);
  state.upgradeOptions = [buyOptions("BACK", enchanted)];
  addBestUpgrades();
  assert.deepEqual(characterPlan(character), { BACK: [{ itemId: 60, enchantId: 99 }] });
});

test("of two copies, one with the enchant already, a pick planned with that enchant for the other one has its tick", function ticksSecondCopy() {
  const cloak = testCloak();
  const { character, snapshot } = resetPlanner([cloak]);
  useEnchants();
  snapshot.faction = "Horde";
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 60: 2 }, gearCopies: { bags: { 60: [{ bonusIds: [], enchantId: AGILITY_ENCHANT }, { bonusIds: [], enchantId: 0 }] } } })]);
  const other = buyOf(withEnchant(cloak, AGILITY_ENCHANT), { itemCost: null, source: { type: "owned", place: "bags" }, enchant: agilityBy({ kind: "self" }) });
  toggleBuy("BACK", other);
  assert.equal(buyRowPickView(other, character, "BACK").picked, true);
  toggleBuy("BACK", other);
  assert.deepEqual(characterPlan(character), {});
});

test("a buy row warns about a reputation you miss and a set bonus you'd lose, except for the gear you wear", function buyRowWarnings() {
  const savedSets = window.FOREVER_ITEM_SETS;
  const cloak = Object.assign(testCloak(), { reputation: "Requires Warsong Outriders - Honored", reputationRequirement: { factionId: 889, tier: 5 } });
  const { character, snapshot } = resetPlanner([cloak]);
  const back = slotOf("BACK");
  snapshot.equipment = { BACK: sampleItem({ id: 64, slot: "CLOAK" }), HEAD: sampleItem({ id: 65 }) };
  try {
    window.FOREVER_ITEM_SETS = { items: { 64: 162, 65: 162 }, sets: { 162: ["Embrace of the Viper", [2]] } };
    assert.deepEqual(buyRowView(buyOf(cloak, {}), character, snapshot, back).notes, { requirements: ["Requires Warsong Outriders - Honored (you're Neutral)"], setBreak: "Breaks Embrace of the Viper (2 worn)" });
    assert.equal(buyRowView(buyOf(cloak, { worn: true, itemCost: null }), character, snapshot, back).notes, null);
  } finally {
    window.FOREVER_ITEM_SETS = savedSets;
  }
});

test("Refresh keeps an item hidden while its enchant makes it worth buying, whichever list shows", function keepsHiddenBuys() {
  const cloak = sampleItem({ id: 60, name: "Sentry Cloak", slot: "CLOAK", itemSubclass: "Cloth", stats: { AGILITY: 10 } });
  const { character, snapshot } = resetPlanner([cloak], { hiddenItemIds: [60] });
  useEnchants();
  snapshot.equipment = { BACK: sampleItem({ id: 64, name: "Worn Cloak", slot: "CLOAK", stats: { AGILITY: 11 } }) };
  useRecipes([Object.assign(trainerRecipe(101, "Enchanting"), { reagents: [[DUST, 1]] })]);
  state.tsm = tsmPrices({ scope: "Horde", prices: { 60: listed(100), [DUST]: listed(100) } });
  assert.deepEqual(pruneNotInterested(character, snapshot), { items: [], dungeons: [] });
  chooseGearList("buys");
  try {
    assert.deepEqual(pruneNotInterested(character, snapshot), { items: [], dungeons: [] });
  } finally {
    chooseGearList("upgrades");
  }
  assert.deepEqual(character.hiddenItemIds, [60]);
  window.FOREVER_ENCHANTS = undefined;
  assert.deepEqual(pruneNotInterested(character, snapshot), { items: ["Sentry Cloak"], dungeons: [] });
});

test("a buy row says what a weapon needs first, like the other list", function buyRowNotes() {
  const staff = sampleItem({ id: 62, name: "Plain Staff", slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Staff" });
  const { character, snapshot } = resetPlanner([staff]);
  snapshot.weaponSpells = [];
  assert.deepEqual(buyRowView(buyOf(staff, {}), character, snapshot, slotOf("MAIN_HAND")).notes, { requirements: ["Train Staves first"], setBreak: "" });
  assert.equal(buyRowView(buyOf(testCloak(), {}), character, snapshot, slotOf("BACK")).notes, null);
});

test("with only better enchants for worn gear in the list, the empty plan offers nothing to add", function onlyWornRows() {
  const cloak = testCloak();
  resetPlanner([cloak]);
  state.upgradeOptions = [buyOptions("BACK", buyOf(cloak, { worn: true, itemCost: null }))];
  assert.equal(gearPlanView()?.hasUpgrades, false);
  state.upgradeOptions = [buyOptions("BACK", buyOf(cloak, {}))];
  assert.equal(gearPlanView()?.hasUpgrades, true);
});
