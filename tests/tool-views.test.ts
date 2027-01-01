import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { auction, guideOf, guideStep, listed, questieDetails, questieItem, tsmPrices } from "./helpers/fixtures.ts";
import { defaultCraftingList, planList } from "../web/src/crafting-plan.ts";
import type { CraftingEntry, OfferPlace, PlanMode, ShoppingLine, TakingLine } from "../web/src/crafting-plan.ts";
import { buildGuide } from "../web/src/profession-guide.ts";
import type { Guide, GuideStep } from "../web/src/profession-guide.ts";
import type { RecipeLevels } from "../web/src/profession-recipes.ts";
import { state } from "../web/src/state.ts";
import type { AuctionPrices } from "../web/src/price-source.ts";
import type { Character, SavedGuide } from "../web/src/types.ts";
import { crafting } from "../web/src/ui/crafting-settings.ts";
import { currentSupply } from "../web/src/ui/price-scope.ts";
import { craftingEntryView, craftingSummaryView } from "../web/src/ui/crafting-page.ts";
import type { SearchSuggestion } from "../web/src/ui/crafting-page.ts";
import { craftingItemSearchView } from "../web/src/ui/crafting-item-search.ts";
import { craftedItemTooltip } from "../web/src/ui/item-tooltip.ts";
import { settingsDialogView, settingsFolderView } from "../web/src/ui/settings.ts";
import { dataStatusView, folderPermissionNotice, missingDataNotices } from "../web/src/ui/missing-data.ts";
import { useFolderScope } from "../web/src/folder-data.ts";
import { professionGuideChecklistGroupView, professionGuideChecklistLineView } from "../web/src/ui/profession-checklist.ts";
import type { ChecklistGroup, ChecklistItem, ChecklistLine, LessonRow, SkipNote } from "../web/src/ui/profession-checklist.ts";
import { guideStepClasses, learnStepClasses, materialChevronClasses, materialExpandLabel, professionGuideStepView } from "../web/src/ui/profession-step-rows.ts";
import type { MaterialTreeRow } from "../web/src/ui/profession-step-rows.ts";
import { guideForm, professionFormView } from "../web/src/ui/profession-page.ts";
import { otherPlanView, planControlsView, planTotals, professionPlanView } from "../web/src/ui/profession-stage-rows.ts";
import { MAKING_PLAN_LABEL, planning } from "../web/src/ui/planning.ts";

const LEATHER = 2318;
const THREAD = 2320;
const ARMOR = 5000;
const LINEN = 2589;
const WOOL = 2592;

interface CraftingSetUp {
  prices: AuctionPrices["prices"];
  overrides?: Record<string, PlanMode>;
}

function setUpCrafting(options: CraftingSetUp): void {
  const { snapshot } = resetPlanner();
  snapshot.faction = "Horde";
  window.FOREVER_CRAFTING_ITEMS = {
    [LEATHER]: { name: "Light Leather", quality: "COMMON", icon: 1, vendorPrice: 0 },
    [THREAD]: { name: "Coarse Thread", quality: "COMMON", icon: 2, vendorPrice: 10 },
    [ARMOR]: { name: "Leather Armor", quality: "UNCOMMON", icon: 3, vendorPrice: 0 }
  };
  window.FOREVER_RECIPES = [{ id: 1, profession: "Leatherworking", itemId: ARMOR, quantity: 1, reagents: [[LEATHER, 4], [THREAD, 2]] }];
  window.FOREVER_RECIPE_LEVELS = {};
  state.questie = questieDetails({ items: { [THREAD]: questieItem([{ type: "vendor", npc: "Supplier" }]) } });
  state.tsm = tsmPrices({ prices: options.prices });
  const entries: CraftingEntry[] = [{ itemId: ARMOR, quantity: 1 }];
  crafting.list = Object.assign(defaultCraftingList(), { entries: entries, overrides: options.overrides || {} });
}

function armorEntry(options: CraftingSetUp, moveUp: number | null, moveDown: number | null) {
  setUpCrafting(options);
  return craftingEntryView(planList(crafting.list, "Test Hero", currentSupply())[0], 0, moveUp, moveDown);
}

test("a craft's verdict says what crafting saves, what buying saves, or that it isn't for sale ready-made", function craftVerdicts() {
  assert.deepEqual(armorEntry({ prices: { [LEATHER]: auction(50), [ARMOR]: listed(1000) } }, null, null).verdict, { isForSale: true, readyMade: 1000, hasSaving: true, saving: 780, hasLoss: false, loss: 0 });
  assert.deepEqual(armorEntry({ prices: { [LEATHER]: auction(500), [ARMOR]: listed(1000) }, overrides: { [ARMOR]: "craft" } }, null, null).verdict, { isForSale: true, readyMade: 1000, hasSaving: false, saving: 0, hasLoss: true, loss: 1020 });
  assert.deepEqual(armorEntry({ prices: { [LEATHER]: auction(50) } }, null, null).verdict, { isForSale: false, readyMade: 0, hasSaving: false, saving: 0, hasLoss: false, loss: 0 });
  assert.deepEqual(armorEntry({ prices: { [LEATHER]: auction(50), [ARMOR]: auction(1000) } }, null, null).verdict, { isForSale: false, readyMade: 0, hasSaving: false, saving: 0, hasLoss: false, loss: 0 });
});

test("a craft's move buttons show only when it can move, and each is off where it can't go", function moveButtons() {
  assert.deepEqual(armorEntry({ prices: {} }, null, 2).moves, { upDisabled: true, downDisabled: false, showsMoves: true });
  assert.deepEqual(armorEntry({ prices: {} }, 0, null).moves, { upDisabled: false, downDisabled: true, showsMoves: true });
  assert.deepEqual(armorEntry({ prices: {} }, null, null).moves, { upDisabled: true, downDisabled: true, showsMoves: false });
});

test("a craft's quantity field has its own id and shows how many to make", function quantityField() {
  const entry = armorEntry({ prices: {} }, null, null);
  assert.equal(entry.quantityId, "crafting-quantity-0");
  assert.equal(entry.quantity, "1");
  assert.equal(entry.isCrafted, true);
});

function shoppingLine(itemId: number, quantity: number, cost: number, where: OfferPlace | null): ShoppingLine {
  let offer = null;
  if (where !== null) {
    offer = { price: cost / quantity, where: where };
  }
  return { itemId: itemId, quantity: quantity, cost: cost, offer: offer, buyer: "" };
}

function craftingSummary(shopping: ShoppingLine[], taking: TakingLine[]) {
  return craftingSummaryView({ shopping: shopping, taking: taking, professions: [], total: 0, missing: false }, 0);
}

test("the shopping list shows each item's count, cost and where to buy it, or that it has no price", function shoppingList() {
  resetPlanner();
  crafting.list = defaultCraftingList();
  const summary = craftingSummary([shoppingLine(LEATHER, 3, 150, "auction house"), shoppingLine(THREAD, 4, 40, "vendor"), shoppingLine(ARMOR, 1, 0, null)], []);
  assert.deepEqual(summary.shopping, [
    { key: LEATHER, itemId: LEATHER, quantity: " ×3", hasPrice: true, cost: 150, where: " auction house" },
    { key: THREAD, itemId: THREAD, quantity: " ×4", hasPrice: true, cost: 40, where: " vendor" },
    { key: ARMOR, itemId: ARMOR, quantity: " ×1", hasPrice: false, cost: 0, where: "" }
  ]);
  assert.deepEqual(summary.shoppingExport, [
    { itemId: LEATHER, quantity: 3, fromVendor: false },
    { itemId: THREAD, quantity: 4, fromVendor: true },
    { itemId: ARMOR, quantity: 1, fromVendor: false }
  ]);
  assert.equal(summary.hasShopping, true);
  assert.equal(summary.hasNoShopping, false);
  assert.equal(craftingSummary([], []).hasNoShopping, true);
});

test("what to take from your characters says how many and where each one keeps them", function takingList() {
  resetPlanner();
  crafting.list = defaultCraftingList();
  const lines: TakingLine[] = [{ character: "Alt", itemId: LEATHER, places: { bags: 2, bank: 3 }, count: 5, recipient: "" }];
  const summary = craftingSummary([], lines);
  assert.deepEqual(summary.taking, [{ key: "Alt|" + LEATHER, itemId: LEATHER, count: " ×5", places: "Alt: 2 in bags, 3 in bank" }]);
  assert.equal(summary.hasTaking, true);
  assert.equal(craftingSummary([], []).hasTaking, false);
});

test("the character boxes lock while the crafting list doesn't use your characters' materials", function inventoryLock() {
  resetPlanner();
  crafting.list = defaultCraftingList();
  crafting.list.useInventory = true;
  const used = craftingSummary([], []);
  assert.equal(used.useInventory, true);
  assert.equal(used.isLocked, false);
  crafting.list.useInventory = false;
  const unused = craftingSummary([], []);
  assert.equal(unused.useInventory, false);
  assert.equal(unused.isLocked, true);
});

function suggestion(itemId: number, name: string): SearchSuggestion {
  return { itemId: itemId, name: name, before: "", match: name, after: "", qualityClass: "quality-common", professions: "Leatherworking" };
}

type SearchState = Parameters<typeof craftingItemSearchView>[0];

function itemSearch(fields: Partial<SearchState>, suggestions: SearchSuggestion[]) {
  const search: SearchState = { chosen: null, highlighted: -1, isOpen: true, pointed: -1 };
  return craftingItemSearchView(Object.assign(search, fields), suggestions);
}

test("the item search shows the chosen item's icon, or the search icon before anything is chosen", function searchIcon() {
  setUpCrafting({ prices: {} });
  const idle = itemSearch({}, []);
  assert.equal(idle.chosenItem, null);
  assert.equal(idle.iconClasses, "item-search-icon");
  const chosen = itemSearch({ chosen: suggestion(ARMOR, "Leather Armor") }, []);
  assert.equal(chosen.chosenItem?.name, "Leather Armor");
  assert.equal(chosen.iconClasses, "item-search-icon is-chosen");
  assert.equal(itemSearch({}, [suggestion(LEATHER, "Light Leather")]).options[0].icon.name, "Light Leather");
});

test("the item search lists suggestions only while open, before anything is chosen", function suggestionList() {
  setUpCrafting({ prices: {} });
  const suggestions = [suggestion(LEATHER, "Light Leather")];
  assert.equal(itemSearch({}, suggestions).showsList, true);
  assert.equal(itemSearch({ isOpen: false }, suggestions).showsList, false);
  assert.equal(itemSearch({ chosen: suggestions[0] }, suggestions).showsList, false);
  assert.equal(itemSearch({}, []).showsList, false);
});

test("the item search shows the pointed suggestion's tooltip only while the list is open", function pointedTooltip() {
  setUpCrafting({ prices: {} });
  const suggestions = [suggestion(LEATHER, "Light Leather"), suggestion(ARMOR, "Leather Armor")];
  assert.deepEqual(itemSearch({ pointed: 1 }, suggestions).pointedTooltip, craftedItemTooltip(ARMOR));
  assert.equal(itemSearch({ isOpen: false, pointed: 1 }, suggestions).pointedTooltip, null);
  assert.equal(itemSearch({ pointed: -1 }, suggestions).pointedTooltip, null);
  assert.equal(itemSearch({ pointed: 2 }, suggestions).pointedTooltip, null);
});

function isSelected(option: { selected: boolean }): boolean {
  return option.selected;
}

test("the item search marks the highlighted option and points the field at it while the list is open", function highlightedOption() {
  setUpCrafting({ prices: {} });
  const suggestions = [suggestion(LEATHER, "Light Leather"), suggestion(THREAD, "Coarse Thread"), suggestion(ARMOR, "Leather Armor"), suggestion(LINEN, "Linen Cloth")];
  const highlighted = itemSearch({ highlighted: 2 }, suggestions);
  assert.equal(highlighted.options[3].id, "crafting-search-option-3");
  assert.equal(highlighted.activeOption, "crafting-search-option-2");
  assert.equal(itemSearch({ highlighted: -1 }, suggestions).activeOption, undefined);
  assert.equal(itemSearch({ highlighted: 2, isOpen: false }, suggestions).activeOption, undefined);
  assert.equal(highlighted.options[2].classes, "item-search-option is-highlighted");
  assert.equal(highlighted.options[1].classes, "item-search-option");
  assert.deepEqual(highlighted.options.map(isSelected), [false, false, true, false]);
});

test("the settings tabs select the open tab, let only it take focus, and hide the other panels", function settingsTabs() {
  assert.deepEqual(settingsDialogView("folder").tabs, [
    { key: "characters", label: "Characters", id: "settings-tab-characters", panel: "settings-panel-characters", selected: false, tabIndex: -1 },
    { key: "folder", label: "WoW folder", id: "settings-tab-folder", panel: "settings-panel-folder", selected: true, tabIndex: 0 },
    { key: "backup", label: "Backup", id: "settings-tab-backup", panel: "settings-panel-backup", selected: false, tabIndex: -1 }
  ]);
  assert.deepEqual(settingsDialogView("backup").hidden, { characters: true, folder: true, backup: false });
});

test("the WoW folder settings tick each data source that was found", function sourceChecklist() {
  resetPlanner();
  state.wowFolderConnected = true;
  state.questie = questieDetails({});
  const rows = settingsFolderView().sources;
  assert.deepEqual(rows.map(function classOf(row) { return [row.key, row.className]; }), [
    ["addon-status", ""], ["questie-status", "source-found"], ["tsm-status", ""]
  ]);
  assert.equal(rows[1].text, "QuestieDB test: sources for 0 items.");
  state.wowFolderConnected = false;
});

test("a folder that isn't being read gets no source lines, so nothing says to install an addon that may be there, and only a known folder can be disconnected", function unreadFolderSettings() {
  resetPlanner();
  state.wowFolderConnected = false;
  state.folderNeedsPermission = true;
  assert.deepEqual(settingsFolderView(), { status: "Not connected.", sources: [], canDisconnect: true });
  state.folderNeedsPermission = false;
  assert.deepEqual(settingsFolderView(), { status: "Not connected.", sources: [], canDisconnect: false });
  state.wowFolderConnected = true;
  assert.equal(settingsFolderView().canDisconnect, true);
  state.folderCheck = { isGameFolder: false, addons: [] };
  assert.deepEqual(settingsFolderView(), { status: "That isn't the World of Warcraft folder. Pick the one that holds _forever_.", sources: [], canDisconnect: true }, "the game moved");
  state.folderCheck = null;
  state.wowFolderConnected = false;
});

test("the tool pages' data status asks for the folder, shows the price date as a chip, and leaves what's missing to the notices", function dataStatus() {
  resetPlanner();
  useFolderScope({
    currentPriceScope: function pvpHorde() {
      return { ruleset: "PvP", faction: "Horde" };
    },
    questieItemIds: function noItems() {
      return [];
    },
    questieQuestIds: function noQuests() {
      return [];
    }
  });
  state.wowFolderConnected = false;
  assert.deepEqual(dataStatusView(0), { text: "Connect your WoW folder for prices, vendor info and your characters' materials.", isChip: false, isStale: false });
  state.wowFolderConnected = true;
  state.folderRead = true;
  state.questie = questieDetails({});
  state.tsm = tsmPrices({ scope: null });
  assert.deepEqual(dataStatusView(0), { text: "", isChip: false, isStale: false });
  assert.deepEqual(missingDataNotices().map(function lineOf(notice) { return notice.title + notice.text; }), ["No prices for the PvP Horde auction house yet. Add it in the TSM desktop app and let it sync, then press Refresh."]);
  state.tsm = tsmPrices({ scope: null, isEmpty: true });
  assert.deepEqual(missingDataNotices().map(function lineOf(notice) { return notice.title + notice.text; }), ["TSM's price file is empty. Check that your auction house is in the TSM desktop app and restart the app, then press Refresh."]);
  const downloadedAt = Date.UTC(2026, 11, 18, 14, 2);
  state.tsm = tsmPrices({ scope: "PvP-Horde", downloadedAt: downloadedAt });
  const chip = dataStatusView(downloadedAt + 60 * 60 * 1000);
  assert.equal(chip.isChip, true);
  assert.match(chip.text, /^Prices from /);
  assert.equal(chip.isStale, false);
  assert.deepEqual(missingDataNotices(), []);
  state.wowFolderConnected = false;
});

test("while Chrome waits for permission to read the folder, nothing asks to connect it", function noConnectBesideAllow() {
  resetPlanner([]);
  state.folderNeedsPermission = true;
  assert.equal(dataStatusView(0).text, "");
  assert.match(folderPermissionNotice()?.title || "", /^Chrome asks again/);
  state.folderNeedsPermission = false;
  assert.match(dataStatusView(0).text, /^Connect your WoW folder/);
});

test("the price chip keeps its words and is marked stale once the prices are more than three days old", function stalePriceChip() {
  resetPlanner([]);
  state.wowFolderConnected = true;
  state.questie = questieDetails({});
  const downloadedAt = Date.UTC(2026, 11, 18, 14, 2);
  const day = 24 * 60 * 60 * 1000;
  state.tsm = tsmPrices({ scope: "PvP-Horde", downloadedAt: downloadedAt });
  const fresh = dataStatusView(downloadedAt + day);
  assert.equal(fresh.isStale, false);
  assert.equal(dataStatusView(downloadedAt + 3 * day).isStale, false);
  const old = dataStatusView(downloadedAt + 3 * day + 60 * 1000);
  assert.equal(old.isStale, true);
  assert.equal(old.text, fresh.text);
  state.wowFolderConnected = false;
});

function checklistLine(fields: Partial<ChecklistLine>): ChecklistLine {
  const line: ChecklistLine = { key: "a", tick: "bought", done: false, label: "Buy", labelStart: "Buy", person: "", personClass: "", labelEnd: "", note: "", items: [], hasCost: true, hasPrice: true, cost: 100, postage: 0, pattern: null };
  return Object.assign(line, fields);
}

function checklistGroup(fields: Partial<ChecklistGroup>): ChecklistGroup {
  const group: ChecklistGroup = { key: "shop", number: 2, look: { icon: "", nameClass: "" }, name: "Test Hero", place: "", subtitle: "", lines: [], bags: [], vendorTips: [], isShop: true, folds: false };
  return Object.assign(group, fields);
}

function ticked(done: boolean): ChecklistLine[] {
  return [checklistLine({ done: done })];
}

test("a checklist group that folds is a details box, open until everything in it is ticked", function foldingGroup() {
  const open = professionGuideChecklistGroupView(checklistGroup({ folds: true, lines: ticked(false) }), true, false);
  assert.equal(open.wrapperTag, "details");
  assert.equal(open.headTag, "summary");
  assert.deepEqual(open.wrapperAttributes, { open: true });
  assert.deepEqual(professionGuideChecklistGroupView(checklistGroup({ folds: true, lines: ticked(true) }), true, false).wrapperAttributes, { open: false });
});

test("a checklist group that never folds is a plain section, and a finished group is marked done", function plainGroup() {
  const finished = professionGuideChecklistGroupView(checklistGroup({ folds: false, lines: ticked(true) }), true, false);
  assert.equal(finished.wrapperTag, "section");
  assert.equal(finished.headTag, "div");
  assert.deepEqual(finished.wrapperAttributes, {});
  assert.equal(finished.groupClasses, "panel guide-group guide-group-done");
  assert.equal(professionGuideChecklistGroupView(checklistGroup({ folds: false, lines: ticked(false) }), true, false).groupClasses, "panel guide-group");
});

function checklistItem(key: string): ChecklistItem {
  return { key: key, itemId: LINEN, quantity: "2×", detail: "" };
}

test("only the auction house group offers Tick all and the copy buttons, and bags show only when they hold something", function groupActions() {
  const shop = professionGuideChecklistGroupView(checklistGroup({ isShop: true }), true, true);
  assert.equal(shop.showsTickAll, true);
  assert.equal(shop.showsCopyButtons, true);
  assert.equal(shop.hasBags, false);
  const bought = professionGuideChecklistGroupView(checklistGroup({ isShop: true }), false, false);
  assert.equal(bought.showsTickAll, false);
  assert.equal(bought.showsCopyButtons, false);
  const bank = professionGuideChecklistGroupView(checklistGroup({ isShop: false, bags: [checklistItem("a")] }), true, true);
  assert.equal(bank.showsTickAll, false);
  assert.equal(bank.showsCopyButtons, false);
  assert.equal(bank.hasBags, true);
});

test("a checklist line stacks several items and is marked when ticked", function checklistLineLayout() {
  assert.equal(professionGuideChecklistLineView(checklistLine({ items: [checklistItem("a")] })).textClasses, "guide-check-text");
  assert.equal(professionGuideChecklistLineView(checklistLine({ items: [checklistItem("a"), checklistItem("b")] })).textClasses, "guide-check-text guide-check-stacked");
  assert.equal(professionGuideChecklistLineView(checklistLine({ done: true })).lineClasses, "guide-check-line guide-check-done");
  assert.equal(professionGuideChecklistLineView(checklistLine({ done: false })).lineClasses, "guide-check-line");
});

function patternLine(skipNote: SkipNote | null): ChecklistLine {
  const pattern: LessonRow = { key: 7, itemId: 5633, patternItemId: 13492, name: "Great Rage Potion", where: "from skill 186", cost: 1800, hasCost: true, source: { text: "", lines: [] }, skipNote: skipNote, fromVendor: false, heldBy: null };
  return checklistLine({ tick: "task", pattern: pattern });
}

test("a pattern's skip note hides while skipping that pattern makes the plan again", function skipNoteWhilePlanning() {
  const note: SkipNote = { text: "the plan costs ", copper: 12000, after: " more" };
  const line = patternLine(note);
  const plain = professionGuideChecklistLineView(checklistLine({}));
  assert.equal(plain.skipLabel, "");
  assert.equal(plain.skipNote, null);
  assert.equal(professionGuideChecklistLineView(line).skipLabel, "Skip this pattern");
  assert.equal(professionGuideChecklistLineView(line).skipNote, note);
  planning.busy = true;
  try {
    planning.key = "skip:8";
    assert.equal(professionGuideChecklistLineView(line).skipLabel, "Skip this pattern");
    assert.equal(professionGuideChecklistLineView(line).skipNote, note);
    assert.equal(professionGuideChecklistLineView(line).busy, true);
    planning.key = "skip:7";
    assert.equal(professionGuideChecklistLineView(line).skipLabel, MAKING_PLAN_LABEL);
    assert.equal(professionGuideChecklistLineView(line).skipNote, null);
  } finally {
    planning.busy = false;
    planning.key = "";
  }
});

interface ShownStep {
  step: GuideStep;
  from: number;
  done: boolean;
  materialTree: MaterialTreeRow[];
}

function stepView(fields: Partial<ShownStep>) {
  window.FOREVER_RECIPE_NAMES = window.FOREVER_RECIPE_NAMES || {};
  const shown: ShownStep = Object.assign({ step: guideStep({}), from: 0, done: false, materialTree: [] }, fields);
  return professionGuideStepView(shown.step, shown.from, shown.done, shown.materialTree);
}

test("a step, a part to make first and a recipe to learn are marked once ticked", function stepClasses() {
  assert.equal(stepView({ done: true }).rowClasses, "guide-step panel guide-step-done");
  assert.equal(stepView({ done: false }).rowClasses, "guide-step panel");
  assert.equal(guideStepClasses(true), "guide-step panel guide-step-done");
  assert.equal(guideStepClasses(false), "guide-step panel");
  assert.equal(learnStepClasses(true), "guide-step panel guide-learn-step guide-step-done");
  assert.equal(learnStepClasses(false), "guide-step panel guide-learn-step");
});

test("a step links its item only when the item data knows it, and lists the materials for all its crafts", function stepItemAndReagents() {
  window.FOREVER_CRAFTING_ITEMS = {
    [LINEN]: { name: "Linen Cloth", quality: "COMMON", icon: 1, vendorPrice: 0 },
    [WOOL]: { name: "Wool Cloth", quality: "COMMON", icon: 2, vendorPrice: 0 }
  };
  window.FOREVER_RECIPE_NAMES = { 5: "Bolt of Woolen Cloth" };
  assert.equal(stepView({ step: guideStep({ itemId: LINEN }) }).knownItemId, LINEN);
  assert.equal(stepView({ step: guideStep({ itemId: 9999 }) }).knownItemId, null);
  assert.equal(stepView({ step: guideStep({ itemId: null }) }).knownItemId, null);
  assert.equal(stepView({ step: guideStep({ recipeId: 5, itemId: 9999 }) }).name, "Bolt of Woolen Cloth");
  assert.equal(stepView({ step: guideStep({ crafts: 3, reagents: [[LINEN, 2], [WOOL, 1]] }) }).reagents, "6× Linen Cloth, 3× Wool Cloth");
  assert.equal(stepView({ step: guideStep({ to: 180 }), from: 170 }).range, "170 → 180");
});

test("a material's expand button turns its chevron and says whether it shows or hides the parts", function materialExpand() {
  assert.equal(materialChevronClasses(true), "material-chevron material-chevron-open");
  assert.equal(materialChevronClasses(false), "material-chevron");
  assert.equal(materialExpandLabel(true), "Hide what it's made from");
  assert.equal(materialExpandLabel(false), "Show what it's made from");
});

function savedPlan(guide: Guide): SavedGuide {
  return { createdAt: 0, guide: guide, doneSteps: [], boughtMaterials: [] };
}

test("the plan button offers new plans once the profession has one, and says so while it makes them", function makePlansButton() {
  const { character } = resetPlanner();
  guideForm.profession = "Tailoring";
  const saved = savedPlan(guideOf({}));
  assert.equal(professionFormView().makeLabel, "Make a plan");
  character.professionGuides = { Tailoring: saved };
  assert.equal(professionFormView().makeLabel, "Make new plans");
  character.professionGuides = {};
  character.profitGuides = { Tailoring: saved };
  assert.equal(professionFormView().makeLabel, "Make new plans");
  character.profitGuides = {};
  planning.key = "form";
  try {
    assert.equal(professionFormView().makeLabel, MAKING_PLAN_LABEL);
  } finally {
    planning.key = "";
  }
});

test("making a plan waits until the whole folder is read, so it never misses the vendors", function waitsForFirstRead() {
  resetPlanner();
  state.tsm = tsmPrices({ scope: "Normal-Horde" });
  state.wowFolderConnected = true;
  assert.deepEqual([professionFormView().hasNoPrices, professionFormView().makeDisabled], [true, true]);
  state.folderRead = true;
  assert.deepEqual([professionFormView().hasNoPrices, professionFormView().makeDisabled], [false, false]);
});

test("making a plan waits for auction house prices and for the plan being made", function makePlansDisabled() {
  resetPlanner();
  assert.equal(professionFormView().hasNoPrices, true);
  assert.equal(professionFormView().makeDisabled, true);
  state.tsm = tsmPrices({ scope: "Normal-Horde" });
  assert.equal(professionFormView().hasNoPrices, false);
  assert.equal(professionFormView().makeDisabled, false);
  planning.busy = true;
  try {
    assert.equal(professionFormView().makeDisabled, true);
  } finally {
    planning.busy = false;
  }
});

test("a profession already at 300 offers no plan until its first skill is lowered", function noPlanAtTheTop() {
  resetPlanner();
  state.tsm = tsmPrices({ scope: "Normal-Horde" });
  const from = guideForm.from;
  guideForm.from = 300;
  try {
    assert.equal(professionFormView().makeDisabled, true);
    guideForm.from = 299;
    assert.equal(professionFormView().makeDisabled, false);
  } finally {
    guideForm.from = from;
  }
});

test("the character choice lists only characters the addon has saved", function characterChoice() {
  resetPlanner();
  const bankAlt: Character = { slug: "bank-alt", displayName: "Bank Alt", hiddenItemIds: [] };
  state.settings.characters.push(bankAlt);
  assert.deepEqual(professionFormView().characters, [{ slug: "test-hero", name: "Test Hero" }]);
  assert.equal(professionFormView().selectedSlug, "test-hero");
});

function ANYONE(): boolean {
  return true;
}

function linenPlan(): Character {
  const { character, snapshot } = resetPlanner();
  snapshot.faction = "Horde";
  snapshot.professions = [{ name: "Tailoring", skillPoints: 70, recipeIds: [] }];
  window.FOREVER_CRAFTING_ITEMS = { [LINEN]: { name: "Linen Cloth", quality: "COMMON", icon: 1, vendorPrice: 0 } };
  window.FOREVER_TOOLS = { categories: {}, items: {} };
  window.FOREVER_RECIPES = [{ id: 1, profession: "Tailoring", itemId: 100, quantity: 1, reagents: [[LINEN, 1]] }];
  window.FOREVER_TRAINING_COSTS = undefined;
  window.FOREVER_STACK_SIZES = { [LINEN]: 20 };
  const levels: Record<string, RecipeLevels> = { 1: [1, 100, 120, 140] };
  window.FOREVER_RECIPE_LEVELS = levels;
  window.FOREVER_RECIPE_NAMES = {};
  state.questie = questieDetails({});
  state.tsm = tsmPrices({ prices: { [LINEN]: auction(10) }, scope: "Normal-Horde" });
  state.inventory = null;
  crafting.list = defaultCraftingList();
  guideForm.profession = "Tailoring";
  return character;
}

function linenGuide(from: number, to: number): Guide {
  return buildGuide("Tailoring", from, to, { knownRecipeIds: [], canCraft: ANYONE, ownedTools: [] }, currentSupply());
}

test("skipped recipes are listed only for a saved plan, each with its own Undo", function skippedRecipes() {
  const character = linenPlan();
  window.FOREVER_CRAFTING_ITEMS[100] = { name: "Linen Shirt", quality: "COMMON", icon: 1, vendorPrice: 0 };
  assert.deepEqual(planControlsView(professionPlanView(), null).skippedRecipes, []);
  character.professionGuides = { Tailoring: savedPlan(Object.assign(linenGuide(70, 80), { skippedRecipeIds: [1] })) };
  const controls = planControlsView(professionPlanView(), null);
  assert.equal(controls.hasSkippedRecipes, true);
  assert.deepEqual(controls.skippedRecipes, [{ recipeId: 1, name: "Linen Shirt", separator: "", undoLabel: "Undo" }]);
  planning.key = "undo:1";
  try {
    assert.equal(planControlsView(professionPlanView(), null).skippedRecipes[0].undoLabel, MAKING_PLAN_LABEL);
  } finally {
    planning.key = "";
  }
});

function titleOf(stage: { title: string }): string {
  return stage.title;
}

test("without a saved plan the page has no stages, summary or totals, and with one it shows them", function planViews() {
  const character = linenPlan();
  assert.equal(professionPlanView(), null);
  assert.equal(otherPlanView(), null);
  const saved = savedPlan(linenGuide(70, 80));
  character.professionGuides = { Tailoring: saved };
  character.profitGuides = { Tailoring: saved };
  const plan = professionPlanView();
  assert.ok(plan);
  assert.deepEqual(plan.stages.map(titleOf), ["Apprentice 70 → 75", "Journeyman 75 → 80"]);
  assert.equal(plan.showsStageTotals, true);
  assert.equal(plan.summary.title, "Tailoring 70 → 80");
  assert.equal(plan.summary.total, 100);
  assert.equal(plan.undoesNewPlan, false);
  assert.deepEqual(otherPlanView(), planTotals(saved, 70, character));
  assert.match(plan.made, / · your skill 70$/);
});

test("the tabs show once either plan exists, and a missing plan offers to be made", function planTabsShown() {
  linenPlan();
  const none = planControlsView(null, null);
  assert.equal(none.showsTabs, false);
  assert.equal(none.isMissingPlan, false);
  const missing = planControlsView(null, { total: 100, moneyBack: 0, salesBack: 0 });
  assert.equal(missing.showsTabs, true);
  assert.equal(missing.isMissingPlan, true);
  assert.equal(missing.missingPlanText, "There's no \"Sell to vendors\" plan for these skills yet.");
  assert.equal(missing.missingPlanLabel, "Make this plan");
  assert.deepEqual(missing.tabs.map(function hasPlanOf(tab) { return [tab.path, tab.hasPlan]; }), [["easy", false], ["profit", true]]);
});
