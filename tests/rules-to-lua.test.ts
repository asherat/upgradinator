import { runPublicScript } from "./helpers/globals.ts";
import { resetPlanner } from "./helpers/realm.ts";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { LuaFactory } from "wasmoon";
import type { LuaEngine } from "wasmoon";
import { translatedRules } from "../tools/rules-to-lua.ts";
import { plannedBuys } from "../web/src/buy-and-enchant.ts";
import { itemsInGame } from "../web/src/item-catalog.ts";
import { forgetAllEntries } from "../web/src/keyed-cache.ts";
import type { ItemPrice } from "../web/src/price-source.ts";
import { canUseItem, characterWeights, itemScore, slotsForItem } from "../web/src/scoring.ts";
import type { Character, FolderData, Item, SlotDefinition, Snapshot, UpgradeOptions, Weights } from "../web/src/types.ts";

interface Player {
  character: Character;
  snapshot: Snapshot;
}

const DATA_SCRIPTS = ["items", "item-scan", "later-items", "item-effects", "item-limits", "enchants", "recipes", "crafting-items", "recipe-levels", "quests", "training-costs", "favor-items", "vendor-stock", "vendor-reputations"];
const WINDOW_NAMES = ["GAME_RULES", "ZONE_GUIDE", "FOREVER_DUNGEONS", "FOREVER_RACE_BITS", "FOREVER_ITEMS", "FOREVER_ITEM_SCAN", "FOREVER_LATER_ITEMS", "FOREVER_ITEM_EFFECTS", "FOREVER_ITEM_LIMITS", "FOREVER_ENCHANTS", "FOREVER_RECIPES", "FOREVER_CRAFTING_ITEMS", "FOREVER_RECIPE_LEVELS", "FOREVER_RECIPE_NAMES", "FOREVER_TRAINING_COSTS", "FOREVER_FAVOR_ITEMS", "FOREVER_VENDOR_LIMITS", "FOREVER_VENDOR_REPUTATIONS", "FOREVER_ELITE_QUEST_IDS"];
const ITEMS_KEPT_ONE_IN = 8;
const LEVELS = [14, 47];
const SCORED_ITEMS = 150;
const CLASS_NAMES: Record<string, string> = { druid: "Druid", warrior: "Warrior", paladin: "Paladin", hunter: "Hunter", rogue: "Rogue", shaman: "Shaman", priest: "Priest", mage: "Mage", warlock: "Warlock" };
const ENCHANTING_RECIPES = [7418, 7420, 7421, 7426, 7454, 7457, 7748];

const COMPARED_IN_LUA = `
local rules, folder = addon.rules, folderData

local function text(value)
  if value == nil then
    return "-"
  end
  if type(value) == "number" then
    return string.format("%.10g", value)
  end
  return tostring(value)
end

local function field(source, name)
  return source and source[name]
end

function listOf(snapshot, character)
  rules:forgetAllEntries()
  local rows = {}
  for _, options in ipairs(rules:plannedBuys(snapshot, character, folder, true).allOptions) do
    local candidate = options.best
    local buy = candidate.buy
    rows[#rows + 1] = table.concat({ options.slotDefinition.key, text(candidate.item.id), text(field(candidate.item.suffix, "name")), text(candidate.availableLevel), text(candidate.gain), text(buy.itemCost), text(buy.wornUntil), text(buy.worn), text(buy.anySuffix), text(field(buy.source, "type")), text(field(buy.enchant, "enchantId")), text(field(buy.enchant, "cost")) }, " | ")
  end
  return table.concat(rows, "\\n")
end

function scoresOf(snapshot, character, pairs)
  local weights = rules:characterWeights(character, snapshot)
  local scores = {}
  for index, pair in ipairs(pairs) do
    scores[index] = text(rules:itemScore(rules:itemById(pair[1]), weights, pair[2]))
  end
  return table.concat(scores, " ")
end

function usableOf(snapshot)
  local usable = {}
  for _, item in ipairs(addon.ruleData.FOREVER_ITEMS) do
    if rules:canUseItem(item, snapshot, folder) then
      usable[#usable + 1] = text(item.id)
    end
  end
  return table.concat(usable, " ")
end
`;

let lua: LuaEngine;
let folder: FolderData;
let randomState = 7;

function random(): number {
  randomState = (randomState * 16807) % 2147483647;
  return randomState / 2147483647;
}

function oneOf<T>(choices: T[]): T {
  return choices[Math.floor(random() * choices.length)];
}

function luaKey(key: string): string {
  if (/^(0|[1-9]\d*)$/.test(key)) {
    return "[" + key + "]";
  }
  return "[" + JSON.stringify(key) + "]";
}

function luaFields(source: object): string[] {
  return Object.entries(source).filter(function hasValue(entry) {
    return entry[1] !== undefined && entry[1] !== null;
  }).map(function fieldText(entry) {
    return luaKey(entry[0]) + "=" + luaText(entry[1]);
  });
}

function luaText(value: unknown): string {
  if (Array.isArray(value)) {
    assert.ok(!value.includes(null), "a list with gaps can't go to Lua");
    return "{" + value.map(luaText).join(",") + "}";
  }
  if (typeof value === "object" && value !== null) {
    return "{" + luaFields(value).join(",") + "}";
  }
  return JSON.stringify(value);
}

function madeUpPrices(): FolderData {
  const prices: Record<string, ItemPrice> = {};
  const itemIds = Object.keys(window.FOREVER_CRAFTING_ITEMS).map(Number).concat(window.FOREVER_ITEMS.map(function idOf(item) { return item.id; }));
  for (const itemId of itemIds) {
    if (random() < 0.7) {
      const price = Math.round(100 * Math.pow(10, 3 * random()));
      prices[itemId] = { buyNow: price, usual: Math.round(price * (0.7 + random())), listed: 1 + Math.floor(random() * 20) };
    }
  }
  return { questie: null, tsm: { prices: prices, isEmpty: false, scope: "Normal-Horde", downloadedAt: 1 }, inventory: null };
}

function itemLevelOf(item: Item): number {
  return item.usableLevel || 1;
}

function wornIn(slotDefinition: SlotDefinition, snapshot: Snapshot): Item | undefined {
  return oneOf(window.FOREVER_ITEMS.filter(function fits(item) {
    return slotDefinition.itemSlots.indexOf(item.slot) !== -1 && itemLevelOf(item) <= snapshot.level && itemLevelOf(item) >= snapshot.level - 18 && canUseItem(item, snapshot, folder);
  }));
}

function dress(snapshot: Snapshot): void {
  for (const slotDefinition of window.GAME_RULES.equipmentSlots) {
    const worn = wornIn(slotDefinition, snapshot);
    if (!slotDefinition.cosmetic && worn !== undefined && random() < 0.75) {
      snapshot.equipment[slotDefinition.key] = worn;
    }
  }
}

function talentSpecOf(specKey: string): string {
  if (specKey === window.GAME_RULES.feralSpecs.bear) {
    return window.GAME_RULES.feralSpecs.cat;
  }
  return specKey;
}

function feralFormOf(specKey: string): "cat" | "bear" {
  if (specKey === window.GAME_RULES.feralSpecs.bear) {
    return "bear";
  }
  return "cat";
}

function madeUpPlayer(specKey: string, level: number): Player {
  const spec = talentSpecOf(specKey);
  const snapshot: Snapshot = {
    level: level, className: CLASS_NAMES[specKey.split("-")[0]], factionType: "HORDE", ruleset: oneOf(["Normal", "PvP"]), equipment: {}, talentSpecs: [spec],
    talentHit: [{ melee: oneOf([0, 1, 3]), spell: oneOf([0, 2, 6]) }], talentPoints: [{ [String(window.GAME_RULES.specs[spec].talentTree)]: level - 9 }],
    completedQuestIds: [], questLog: [], reputations: {}, money: oneOf([5000, 400000, 30000000]),
    professions: oneOf([[], [{ name: "Enchanting", skillPoints: level * 5, maxSkillPoints: 300, recipeIds: ENCHANTING_RECIPES }], [{ name: "Engineering", skillPoints: level * 5, maxSkillPoints: 300, recipeIds: [] }]])
  };
  const character: Character = { slug: "made-up", displayName: "Made Up", spec: spec, playstyle: oneOf(["questing", "dungeons"]), feralForm: feralFormOf(specKey), hiddenItemIds: [], maxGoldPerUpgrade: oneOf([null, null, 1, 10]) };
  forgetAllEntries();
  dress(snapshot);
  return { character: character, snapshot: snapshot };
}

function suffixOf(options: UpgradeOptions): { suffixName?: string } {
  if (options.best.item.suffix) {
    return { suffixName: options.best.item.suffix.name };
  }
  return {};
}

function hideAndPlan(player: Player): void {
  const rows = plannedBuys(player.snapshot, player.character, folder, true).allOptions as UpgradeOptions[];
  if (rows.length < 3) {
    return;
  }
  player.character.hiddenItemIds = [rows[0].best.item.id];
  player.character.plans = { [String(player.character.spec)]: { [rows[1].slotDefinition.key]: [Object.assign({ itemId: rows[1].best.item.id }, suffixOf(rows[1]))] } };
}

function cell(value: unknown): string {
  if (value === undefined || value === null) {
    return "-";
  }
  if (typeof value === "number") {
    return String(Number(value.toPrecision(10)));
  }
  return String(value);
}

function rowText(options: UpgradeOptions): string {
  const item = options.best.item;
  const buy = options.best.buy!;
  return [options.slotDefinition.key, item.id, item.suffix?.name, options.best.availableLevel, options.best.gain, buy.itemCost, buy.wornUntil, buy.worn, buy.anySuffix, buy.source?.type, buy.enchant?.enchantId, buy.enchant?.cost].map(cell).join(" | ");
}

function siteList(player: Player): string {
  forgetAllEntries();
  return (plannedBuys(player.snapshot, player.character, folder, true).allOptions as UpgradeOptions[]).map(rowText).join("\n");
}

function everyPlayer(): Player[] {
  return Object.keys(window.GAME_RULES.specs).flatMap(function atEveryLevel(specKey) {
    return LEVELS.map(function atLevel(level) { return madeUpPlayer(specKey, level); });
  });
}

function nameOf(player: Player): string {
  return player.snapshot.level + " " + player.character.spec + " " + player.character.playstyle;
}

async function fromLua(expression: string): Promise<string> {
  await lua.doString("answer = " + expression);
  return lua.global.get("answer");
}

function keepSomeItems(): void {
  window.FOREVER_ITEMS = itemsInGame(window.FOREVER_ITEMS, window.FOREVER_ITEM_SCAN, window.FOREVER_LATER_ITEMS).filter(function isKept(item) {
    return item.id % ITEMS_KEPT_ONE_IN === 0;
  });
}

before(async function translateAndLoad() {
  resetPlanner();
  for (const name of DATA_SCRIPTS) {
    runPublicScript("data/" + name + ".js");
  }
  keepSomeItems();
  folder = madeUpPrices();
  lua = await new LuaFactory().createEngine();
  await lua.doString("addon = {}\nlocal function load(...)\n" + translatedRules() + "\nend\nload('Upgradinator', addon)");
  for (const name of WINDOW_NAMES) {
    const value = (window as unknown as Record<string, unknown>)[name];
    assert.notEqual(value, undefined, name + " isn't loaded");
    await lua.doString("addon.ruleData." + name + " = " + luaText(value));
  }
  await lua.doString("folderData = " + luaText(folder) + "\n" + COMPARED_IN_LUA);
});

after(function closeLua() {
  lua.global.close();
});

test("the rules in Lua suggest the same buys as the site for every spec", async function sameBuys() {
  let rows = 0;
  for (const player of everyPlayer()) {
    hideAndPlan(player);
    const expected = siteList(player);
    rows += expected.split("\n").length;
    assert.equal(await fromLua("listOf(" + luaText(player.snapshot) + "," + luaText(player.character) + ")"), expected, nameOf(player));
  }
  assert.ok(rows > 300, "only " + rows + " rows compared");
});

function scoredPairs(snapshot: Snapshot): [number, string][] {
  const pairs: [number, string][] = [];
  for (let count = 0; count < SCORED_ITEMS; count += 1) {
    const item = oneOf(window.FOREVER_ITEMS);
    for (const slotDefinition of slotsForItem(item, snapshot)) {
      pairs.push([item.id, slotDefinition.key]);
    }
  }
  return pairs;
}

function siteScores(pairs: [number, string][], weights: Weights): string {
  const items = new Map(window.FOREVER_ITEMS.map(function byId(item): [number, Item] { return [item.id, item]; }));
  return pairs.map(function scoreOf(pair) {
    return cell(itemScore(items.get(pair[0]), weights, pair[1]));
  }).join(" ");
}

test("the rules in Lua score items exactly as the site does", async function sameScores() {
  for (const player of everyPlayer()) {
    const pairs = scoredPairs(player.snapshot);
    const expected = siteScores(pairs, characterWeights(player.character, player.snapshot));
    assert.equal(await fromLua("scoresOf(" + luaText(player.snapshot) + "," + luaText(player.character) + "," + luaText(pairs) + ")"), expected, nameOf(player));
  }
});

test("the rules in Lua let each class use the same items", async function sameUsableItems() {
  const firstSpecs = Object.keys(window.GAME_RULES.specs).filter(function isFirstOfClass(specKey, position, specKeys) {
    return specKeys.findIndex(function hasClass(other) { return other.split("-")[0] === specKey.split("-")[0]; }) === position;
  });
  for (const specKey of firstSpecs) {
    const snapshot = madeUpPlayer(specKey, 60).snapshot;
    const expected = window.FOREVER_ITEMS.filter(function isUsable(item) { return canUseItem(item, snapshot, folder); }).map(function idOf(item) { return item.id; }).join(" ");
    assert.equal(await fromLua("usableOf(" + luaText(snapshot) + ")"), expected, snapshot.className);
  }
});
