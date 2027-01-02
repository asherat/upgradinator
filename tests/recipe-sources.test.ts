import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { buildToc, encodeBase64, tocLine } from "./helpers/cbor.ts";
import { questieDetails, questieItem } from "./helpers/fixtures.ts";
import { defaultCraftingList } from "../web/src/crafting-plan.ts";
import type { Recipe } from "../web/src/crafting-plan.ts";
import { buildQuestieDetails } from "../web/src/questie.ts";
import type { QuestieDetails } from "../web/src/questie.ts";
import type { PlannerState } from "../web/src/state.ts";
import type { ItemSource } from "../web/src/types.ts";
import { crafting } from "../web/src/ui/crafting-settings.ts";
import { recipeSource, recipeTrainerSource, trainerSource, vendorPatternSource, visitableTrainerIds } from "../web/src/ui/recipe-sources.ts";
import type { RecipeSourceView } from "../web/src/ui/recipe-sources.ts";

const PATTERN = 5577;
const BELT = 5000;
const ZONES = { 17: "The Barrens", 440: "Tanaris", 1537: "Ironforge" };

const PATTERN_RECIPE: Recipe = { id: 10, profession: "Leatherworking", itemId: BELT, quantity: 1, reagents: [[2318, 4]], teachingItemId: PATTERN };

function setUp(): PlannerState {
  const { snapshot, state } = resetPlanner();
  snapshot.faction = "Horde";
  crafting.list = defaultCraftingList();
  window.FOREVER_TRAINING_COSTS = undefined;
  window.FOREVER_RECIPE_LEVELS = {};
  window.FOREVER_RECIPES = [PATTERN_RECIPE];
  window.FOREVER_CRAFTING_ITEMS = {
    [PATTERN]: { name: "Pattern: Fine Leather Belt", quality: "COMMON", icon: 1, vendorPrice: 0 },
    [BELT]: { name: "Fine Leather Belt", quality: "UNCOMMON", icon: 2, vendorPrice: 0 }
  };
  window.FOREVER_MAPS = {
    continents: { Kalimdor: { uiMapId: 1414 } },
    zones: {
      "The Barrens": { continent: "Kalimdor", uiMapId: 1413, rectangle: [0.375, 0.5, 0.625, 0.75] },
      "Tanaris": { continent: "Kalimdor", uiMapId: 1446, rectangle: [0.25, 0.5, 0.75, 1] }
    }
  };
  return state;
}

function patternSoldBy(state: PlannerState, sources: ItemSource[]): void {
  state.questie = questieDetails({ items: { [PATTERN]: questieItem(sources) } });
}

function vendor(npcId: number, npc: string, zone: string, friendlyTo: string): ItemSource {
  return { type: "vendor", npcId: npcId, npc: npc, zone: zone, x: 45, y: 58, friendlyTo: friendlyTo };
}

function prefixes(view: RecipeSourceView): string[] {
  return view.lines.map(function prefixOf(line) {
    return line.prefix + line.npcName + line.suffix + line.coordinates;
  });
}

function questieFromToc(lines: string[], itemIds: number[]): QuestieDetails {
  const toc = buildToc(lines);
  return buildQuestieDetails(toc, itemIds, ZONES, []);
}

test("a pattern sold by a vendor names the pattern, the vendor with a Wowhead link, the zone and the spot on the map", function patternFromVendor() {
  const state = setUp();
  state.questie = questieFromToc([
    tocLine("Item-5577-14", encodeBase64([55])),
    tocLine("Npc-55-S", encodeBase64({ 1: "Torvan Ashgrip", 9: 17, 13: "H" })),
    tocLine("Npc-55-7", encodeBase64({ 17: [[45, 58]] }))
  ], [PATTERN]);
  assert.deepEqual(recipeSource(PATTERN_RECIPE, true), {
    text: "",
    lines: [{
      key: 0,
      prefix: "Pattern: Fine Leather Belt: sold by ",
      npcUrl: "https://www.wowhead.com/forever/npc=55",
      npcName: "Torvan Ashgrip",
      suffix: " in The Barrens",
      coordinates: " (45.0, 58.0)",
      mapAttributes: { "data-map-zone": "The Barrens", "data-map-x": "45", "data-map-y": "58", "data-map-caption": "Torvan Ashgrip, The Barrens (45.0, 58.0)" },
      classes: "recipe-source-line has-map",
      tabIndex: 0
    }]
  });
});

test("without the pattern's name, a source line starts with a capital", function capitalWithoutPatternName() {
  const state = setUp();
  patternSoldBy(state, [vendor(55, "Torvan Ashgrip", "The Barrens", "H"), { type: "drop", npcId: 77, npc: "Sandscale Raider", zone: "Tanaris", x: 60, y: 40 }]);
  assert.deepEqual(prefixes(recipeSource(PATTERN_RECIPE, false)), ["Sold by Torvan Ashgrip in The Barrens (45.0, 58.0)", "Drops from Sandscale Raider in Tanaris (60.0, 40.0)"]);
  assert.deepEqual(prefixes(recipeSource(PATTERN_RECIPE, true)), ["Pattern: Fine Leather Belt: sold by Torvan Ashgrip in The Barrens (45.0, 58.0)", "Pattern: Fine Leather Belt: drops from Sandscale Raider in Tanaris (60.0, 40.0)"]);
  assert.equal(recipeSource(PATTERN_RECIPE, false).lines[1].npcUrl, "https://www.wowhead.com/forever/npc=77");
});

test("a vendor of the other faction is left out, and one that sells to both sides stays", function otherFactionVendor() {
  const state = setUp();
  patternSoldBy(state, [vendor(1, "Alliance Supplier", "The Barrens", "A"), vendor(2, "Goblin Supplier", "Tanaris", "AH"), vendor(3, "Horde Supplier", "The Barrens", "H")]);
  assert.deepEqual(recipeSource(PATTERN_RECIPE, false).lines.map(function nameOf(line) { return line.npcName; }), ["Goblin Supplier", "Horde Supplier"]);
  state.snapshots["test-hero"].faction = "Alliance";
  assert.deepEqual(recipeSource(PATTERN_RECIPE, false).lines.map(function nameOf(line) { return line.npcName; }), ["Alliance Supplier", "Goblin Supplier"]);
});

test("a vendor of your own side sells a pattern but never drops it", function ownSideVendorDropsNothing() {
  const state = setUp();
  state.questie = questieFromToc([
    tocLine("Item-5577-14", encodeBase64([55])),
    tocLine("Item-5577-2", encodeBase64([55])),
    tocLine("Npc-55-S", encodeBase64({ 1: "Torvan Ashgrip", 9: 17, 13: "H" }))
  ], [PATTERN]);
  const lines = prefixes(recipeSource(PATTERN_RECIPE, true));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /sold by Torvan Ashgrip/);
});

test("a vendor's pattern that needs a standing you don't have yet says so", function vendorPatternStanding() {
  const state = setUp();
  window.FOREVER_VENDOR_REPUTATIONS = { items: {}, templates: {}, patterns: { [PATTERN]: [576, 5] } };
  window.FOREVER_REPUTATIONS = { "Timbermaw Hold": { id: 576, side: null } };
  try {
    patternSoldBy(state, [vendor(1, "Quartermaster", "Tanaris", "AH")]);
    assert.equal(vendorPatternSource(PATTERN_RECIPE, PATTERN).text, "Requires Timbermaw Hold - Honored (you're Neutral)");
    window.FOREVER_VENDOR_REPUTATIONS = { items: {}, templates: { 1254: [749, "Hydraxian Waterlords"] }, patterns: { [PATTERN]: [749, 6] } };
    assert.equal(vendorPatternSource(PATTERN_RECIPE, PATTERN).text, "Requires Hydraxian Waterlords - Revered (you're Neutral)");
    window.FOREVER_VENDOR_REPUTATIONS.patterns = { [PATTERN]: [576, 5] };
    state.snapshots["test-hero"].reputations = { 576: 4 };
    assert.equal(vendorPatternSource(PATTERN_RECIPE, PATTERN).text, "Requires Timbermaw Hold - Honored (you're Friendly)");
    assert.deepEqual(prefixes(vendorPatternSource(PATTERN_RECIPE, PATTERN)), ["Sold by Quartermaster in Tanaris (45.0, 58.0)"]);
    state.snapshots["test-hero"].reputations = { 576: 5 };
    assert.equal(vendorPatternSource(PATTERN_RECIPE, PATTERN).text, "");
  } finally {
    window.FOREVER_VENDOR_REPUTATIONS = undefined;
    window.FOREVER_REPUTATIONS = undefined;
  }
});

test("only the first two places that teach a recipe are listed, numbered from 0", function twoPlacesAtMost() {
  const state = setUp();
  patternSoldBy(state, [vendor(1, "First Supplier", "The Barrens", ""), vendor(2, "Second Supplier", "Tanaris", ""), vendor(3, "Third Supplier", "Tanaris", "")]);
  const lines = recipeSource(PATTERN_RECIPE, false).lines;
  assert.deepEqual(lines.map(function keyAndName(line) { return [line.key, line.npcName]; }), [[0, "First Supplier"], [1, "Second Supplier"]]);
});

test("a pattern that is a world drop says so, with no place to show on a map", function worldDropPattern() {
  const state = setUp();
  patternSoldBy(state, [{ type: "world-drop", count: 40 }]);
  assert.deepEqual(recipeSource(PATTERN_RECIPE, false).lines, [{ key: 0, prefix: "World drop", npcUrl: "", npcName: "", suffix: "", coordinates: "", mapAttributes: {}, classes: "recipe-source-line", tabIndex: undefined }]);
  assert.equal(recipeSource(PATTERN_RECIPE, true).lines[0].prefix, "Pattern: Fine Leather Belt: world drop");
});

test("a pattern whose sources have no known place says to check the auction house", function noKnownPlace() {
  const state = setUp();
  patternSoldBy(state, [{ type: "more-drops", count: 3 }, { type: "vendor", npcId: 4, npc: "Wandering Trader" }]);
  assert.deepEqual(recipeSource(PATTERN_RECIPE, true), { text: "Pattern: Fine Leather Belt: source unknown, check the auction house", lines: [] });
  assert.deepEqual(recipeSource(PATTERN_RECIPE, false), { text: "Source unknown, check the auction house", lines: [] });
});

test("without Questie, or when Questie doesn't know the pattern, its source is unknown", function patternWithoutQuestie() {
  const state = setUp();
  state.questie = null;
  assert.equal(recipeSource(PATTERN_RECIPE, false).text, "Source unknown, check the auction house");
  state.questie = questieDetails({ items: {} });
  assert.equal(recipeSource(PATTERN_RECIPE, false).text, "Source unknown, check the auction house");
});

test("a vendor in a zone without a map still gets coordinates, but no hover map", function zoneWithoutMap() {
  const state = setUp();
  patternSoldBy(state, [vendor(9, "Dwarven Supplier", "Ironforge", "")]);
  const line = recipeSource(PATTERN_RECIPE, false).lines[0];
  assert.equal(line.coordinates, " (45.0, 58.0)");
  assert.deepEqual(line.mapAttributes, {});
  assert.equal(line.classes, "recipe-source-line");
});

test("a vendor without a spawn point is shown on its zone's map without coordinates", function vendorWithoutSpawn() {
  const state = setUp();
  patternSoldBy(state, [{ type: "vendor", npcId: 9, npc: "Wandering Trader", zone: "Tanaris", x: null, y: null, friendlyTo: "" }]);
  const line = recipeSource(PATTERN_RECIPE, false).lines[0];
  assert.equal(line.coordinates, "");
  assert.deepEqual(line.mapAttributes, { "data-map-zone": "Tanaris", "data-map-caption": "Wandering Trader, Tanaris" });
  assert.equal(line.classes, "recipe-source-line has-map");
});

test("a pattern dropped by a creature without a name says only where it drops", function namelessDropPattern() {
  const state = setUp();
  patternSoldBy(state, [{ type: "drop", npcId: 260152, npc: "", zone: "Tanaris", x: null, y: null }]);
  const line = recipeSource(PATTERN_RECIPE, false).lines[0];
  assert.equal(line.prefix + line.npcName + line.suffix + line.coordinates, "Drops in Tanaris");
  assert.equal(line.npcUrl, "https://www.wowhead.com/forever/npc=260152");
});

test("a pattern that drops in a dungeon points at the dungeon's entrance on the zone outside", function dungeonDropPattern() {
  const state = setUp();
  patternSoldBy(state, [{ type: "drop", npcId: 2, npc: "Chief Ukorz", zone: "Zul'Farrak", x: 30, y: 40 }]);
  const questie = state.questie as QuestieDetails;
  questie.dungeonEntrances = { "Zul'Farrak": { zone: "Tanaris", x: 39.2, y: 21.3 } };
  const line = recipeSource(PATTERN_RECIPE, false).lines[0];
  assert.equal(line.prefix + line.npcName + line.suffix + line.coordinates, "Drops from Chief Ukorz in Zul'Farrak (39.2, 21.3)");
  assert.deepEqual(line.mapAttributes, { "data-map-zone": "Tanaris", "data-map-x": "39.2", "data-map-y": "21.3", "data-map-caption": "Zul'Farrak entrance, Tanaris (39.2, 21.3)" });
});

test("a recipe with a trainer fee is learned from a trainer, even when a pattern also teaches it", function trainerFeeBeatsPattern() {
  setUp();
  window.FOREVER_TRAINING_COSTS = { recipes: { 10: 1500 }, ranks: {} };
  assert.deepEqual(recipeSource(PATTERN_RECIPE, true), { text: "Learned from a Leatherworking trainer.", lines: [] });
  window.FOREVER_TRAINING_COSTS = undefined;
});

test("a rank learned with a quest names the quest and the giver of the character's own side", function rankQuest() {
  const state = setUp();
  window.FOREVER_TRAINING_COSTS = { recipes: {}, ranks: {} };
  assert.deepEqual(trainerSource("First Aid", "Artisan"), { text: "The quest Triage", lines: [] });
  state.questie = questieFromToc([
    tocLine("Npc-12920-S", encodeBase64({ 1: "Horde Doctor", 9: 17, 13: "H" })),
    tocLine("Npc-12939-S", encodeBase64({ 1: "Alliance Doctor", 9: 17, 13: "A" }))
  ], []);
  assert.deepEqual(prefixes(trainerSource("First Aid", "Artisan")), ["Triage, from Horde Doctor in The Barrens"]);
  assert.deepEqual(trainerSource("First Aid", "Expert"), { text: "Any First Aid trainer", lines: [] });
});

test("a rank learned from a book names the book and who sells it", function rankBook() {
  const state = setUp();
  window.FOREVER_TRAINING_COSTS = { recipes: {}, ranks: {}, rankTrainers: { Cooking: { Expert: [1] } }, rankBooks: { Cooking: { Expert: 16072 } } };
  window.FOREVER_CRAFTING_ITEMS[16072] = { name: "Expert Cookbook", quality: "COMMON", icon: 9, vendorPrice: 10000 };
  state.questie = questieFromToc([
    tocLine("Item-16072-14", encodeBase64([55])),
    tocLine("Npc-55-S", encodeBase64({ 1: "Wulan", 9: 17, 13: "H" })),
    tocLine("Npc-55-7", encodeBase64({ 17: [[26, 69]] }))
  ], [16072]);
  assert.deepEqual(prefixes(trainerSource("Cooking", "Expert")), ["Expert Cookbook: sold by Wulan in The Barrens (26.0, 69.0)"]);
});

test("a rank Wowhead names no trainers for sends you to any trainer of the profession", function anyTrainer() {
  setUpTrainers();
  assert.deepEqual(trainerSource("Leatherworking", "Journeyman"), { text: "Any Leatherworking trainer", lines: [] });
  assert.deepEqual(trainerSource("Mining", "Artisan"), { text: "Any Mining trainer", lines: [] });
});

function setUpTrainers(): PlannerState {
  const state = setUp();
  window.FOREVER_TRAINING_COSTS = { recipes: {}, ranks: {}, rankTrainers: { Leatherworking: { Expert: [7, 3, 4, 2, 1] }, Tailoring: { Artisan: [2], Expert: [6] }, Enchanting: { Artisan: [8] } } };
  state.questie = questieFromToc([
    tocLine("Npc-1-S", encodeBase64({ 1: "Drakk Stonehand", 9: 17, 13: "H", 14: "Artisan Leatherworker" })),
    tocLine("Npc-1-7", encodeBase64({ 17: [[13, 43]] })),
    tocLine("Npc-2-S", encodeBase64({ 1: "Telonis", 9: 17, 13: "A", 14: "Artisan Leatherworker" })),
    tocLine("Npc-3-S", encodeBase64({ 1: "Wandering Tanner", 9: 440 })),
    tocLine("Npc-4-S", encodeBase64({ 1: "Late Tanner", 9: 440, 13: "AH", 14: "Master Leatherworker" })),
    tocLine("Npc-5-S", encodeBase64({ 1: "Brumn Winterhoof", 9: 17, 13: "A", 14: "Expert Leatherworker" })),
    tocLine("Npc-6-S", encodeBase64({ 1: "Fimble Finespindle", 9: 1537, 13: "A", 14: "Expert Tailor" })),
    tocLine("Npc-6-7", encodeBase64({ 1537: [[72, 76]] })),
    tocLine("Npc-8-S", encodeBase64({ 1: "Deep Scholar", 14: "Master Enchanter" })),
    tocLine("Npc-9-S", encodeBase64({ 1: "Una", 9: 17, 13: "H", 14: "Artisan Leatherworker" }))
  ], []);
  return state;
}

test("a rank names the trainers Wowhead says teach it, whatever their title, only your own side's when it has any", function rankTrainers() {
  setUpTrainers();
  assert.deepEqual(trainerSource("Leatherworking", "Expert"), {
    text: "",
    lines: [
      {
        key: 0,
        prefix: "Artisan Leatherworker: ",
        npcUrl: "https://www.wowhead.com/forever/npc=1",
        npcName: "Drakk Stonehand",
        suffix: " in The Barrens",
        coordinates: " (13.0, 43.0)",
        mapAttributes: { "data-map-zone": "The Barrens", "data-map-x": "13", "data-map-y": "43", "data-map-caption": "Drakk Stonehand, The Barrens (13.0, 43.0)" },
        classes: "recipe-source-line has-map",
        tabIndex: 0
      }
    ]
  });
});

test("an Alliance character sees only the Alliance trainers, never one whose title only names the rank", function allianceTrainers() {
  const state = setUpTrainers();
  state.snapshots["test-hero"].faction = "Alliance";
  const names = trainerSource("Leatherworking", "Expert").lines.map(function nameOf(line) { return line.npcName; });
  assert.deepEqual(names, ["Telonis"]);
});

test("a rank with no trainer on your side names neutral ones, two at most", function neutralTrainers() {
  const state = setUpTrainers();
  window.FOREVER_TRAINING_COSTS = { recipes: {}, ranks: {}, rankTrainers: { Leatherworking: { Expert: [2, 3, 4, 8] } } };
  const names = trainerSource("Leatherworking", "Expert").lines.map(function nameOf(line) { return line.npcName; });
  assert.deepEqual(names, ["Wandering Tanner", "Late Tanner"]);
  state.snapshots["test-hero"].faction = "Alliance";
  const allianceNames = trainerSource("Leatherworking", "Expert").lines.map(function nameOf(line) { return line.npcName; });
  assert.deepEqual(allianceNames, ["Telonis"]);
});

test("with none of the rank's trainers on your side or known to Questie, the rank is named instead", function rankOnly() {
  const state = setUpTrainers();
  assert.deepEqual(trainerSource("Tailoring", "Artisan"), { text: "A trainer who teaches Artisan Tailoring", lines: [] });
  state.questie = null;
  assert.deepEqual(trainerSource("Leatherworking", "Expert"), { text: "A trainer who teaches Expert Leatherworking", lines: [] });
});

test("a trainer inside a dungeon shows the dungeon and its entrance, as a vendor there does", function trainerInDungeon() {
  const state = setUp();
  state.questie = questieFromToc([
    tocLine("Npc-9-S", encodeBase64({ 1: "Deep Tanner", 9: 978, 14: "Artisan Leatherworker" }))
  ], []);
  state.questie.zones = { 978: "Zul'Farrak" };
  state.questie.dungeonEntrances = { "Zul'Farrak": { zone: "Tanaris", x: 39.2, y: 21.3 } };
  window.FOREVER_TRAINING_COSTS = { recipes: {}, ranks: {}, rankTrainers: { Leatherworking: { Artisan: [9] } } };
  const view = trainerSource("Leatherworking", "Artisan");
  assert.deepEqual(prefixes(view), ["Artisan Leatherworker: Deep Tanner in Zul'Farrak (39.2, 21.3)"]);
  assert.equal(view.lines[0].mapAttributes["data-map-caption"], "Zul'Farrak entrance, Tanaris (39.2, 21.3)");
});

test("a trainer Questie places in no zone is named without one", function trainerWithoutZone() {
  setUpTrainers();
  const line = trainerSource("Enchanting", "Artisan").lines[0];
  assert.equal(line.prefix + line.npcName + line.suffix + line.coordinates, "Master Enchanter: Deep Scholar");
});

test("a trainer in a zone without a map gets no hover map", function trainerWithoutMap() {
  const state = setUpTrainers();
  state.snapshots["test-hero"].faction = "Alliance";
  const line = trainerSource("Tailoring", "Expert").lines[0];
  assert.equal(line.prefix + line.npcName + line.suffix + line.coordinates, "Expert Tailor: Fimble Finespindle in Ironforge (72.0, 76.0)");
  assert.deepEqual(line.mapAttributes, {});
  assert.equal(line.classes, "recipe-source-line");
});

test("a pattern found in a container names the container and its zone", function patternInContainer() {
  const state = setUp();
  patternSoldBy(state, [{ type: "object", name: "Sealed Crate", zone: "Tanaris" }]);
  assert.deepEqual(prefixes(recipeSource(PATTERN_RECIPE, true)), ["Pattern: Fine Leather Belt: found in Sealed Crate in Tanaris"]);
  assert.deepEqual(prefixes(recipeSource(PATTERN_RECIPE, false)), ["Found in Sealed Crate in Tanaris"]);
});

function trainerNames(source: RecipeSourceView): string[] {
  return source.lines.map(function nameOf(line) { return line.npcName; });
}

test("a recipe names only trainers who teach it, your own side's, the rank's trainers first", function recipeTrainers() {
  setUpTrainers();
  assert.deepEqual(trainerNames(recipeTrainerSource("Leatherworking", "Expert", [9, 1, 2])), ["Drakk Stonehand", "Una"]);
  assert.deepEqual(trainerNames(recipeTrainerSource("Leatherworking", "Expert", [1, 2])), ["Drakk Stonehand"]);
});

test("a recipe every trainer teaches sends you to any trainer, and one whose trainers can't be named says it takes a trainer who teaches it", function recipeWithoutNamedTrainers() {
  const state = setUpTrainers();
  assert.deepEqual(recipeTrainerSource("Leatherworking", "Expert", null), { text: "Any Leatherworking trainer", lines: [] });
  assert.deepEqual(recipeTrainerSource("Leatherworking", "Expert", [2, 5]), { text: "A Leatherworking trainer who teaches it", lines: [] });
  assert.deepEqual(recipeTrainerSource("Engineering", "Expert", []), { text: "An Engineering trainer who teaches it", lines: [] });
  state.questie = null;
  assert.deepEqual(recipeTrainerSource("Leatherworking", "Expert", [9]), { text: "A Leatherworking trainer who teaches it", lines: [] });
});

test("a recipe from a trainer of a profession starting with a vowel says an", function anEnchantingTrainer() {
  setUp();
  window.FOREVER_TRAINING_COSTS = { recipes: { 10: 1500 }, ranks: {} };
  assert.equal(recipeSource(Object.assign({}, PATTERN_RECIPE, { profession: "Enchanting" }), true).text, "Learned from an Enchanting trainer.");
  window.FOREVER_TRAINING_COSTS = undefined;
});

test("a recipe learned in a rank learned from a book still names its trainers, never the book", function recipeInBookRank() {
  setUpTrainers();
  window.FOREVER_TRAINING_COSTS = { recipes: {}, ranks: {}, rankBooks: { Leatherworking: { Expert: 16072 } } };
  assert.deepEqual(trainerNames(recipeTrainerSource("Leatherworking", "Expert", [9])), ["Una"]);
});

test("recipes are grouped on the trainers you can visit: your own side's, else neutral ones", function visitableTrainers() {
  const state = setUpTrainers();
  window.FOREVER_TRAINING_COSTS = { recipes: {}, ranks: {}, recipeTrainers: { 20: [2, 1, 9], 21: [2, 3], 22: [] }, everyTrainerRecipes: [23] };
  assert.deepEqual(visitableTrainerIds(20), [1, 9]);
  assert.deepEqual(visitableTrainerIds(21), [3]);
  assert.deepEqual(visitableTrainerIds(22), []);
  assert.equal(visitableTrainerIds(23), null);
  state.snapshots["test-hero"].faction = "Alliance";
  assert.deepEqual(visitableTrainerIds(20), [2]);
});
