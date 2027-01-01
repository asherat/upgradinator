import type { Inventory, InventoryCharacter, Recipe } from "../../web/src/crafting-plan.ts";
import type { Guide, GuideStep } from "../../web/src/profession-guide.ts";
import type { QuestieDetails } from "../../web/src/questie.ts";
import { slotDefinitionByKey } from "../../web/src/scoring.ts";
import type { AuctionPrices, ItemPrice } from "../../web/src/price-source.ts";
import type { Candidate, GuideDungeon, Item, ItemSource, QuestieItemDetail, SlotDefinition } from "../../web/src/types.ts";

export function tsmPrices(fields: Partial<AuctionPrices>): AuctionPrices {
  return Object.assign({ prices: {}, isEmpty: false, scope: null, downloadedAt: 0 }, fields);
}

export function auction(copper: number): ItemPrice {
  return { buyNow: 0, listed: 0, usual: copper };
}

export function listed(copper: number): ItemPrice {
  return { buyNow: copper, listed: 1, usual: copper };
}

export function questieItem(sources: ItemSource[], fields?: Partial<QuestieItemDetail>): QuestieItemDetail {
  return Object.assign({ sources: sources, quests: [], vendorFaction: null }, fields);
}

export function questieDetails(fields: Partial<QuestieDetails>): QuestieDetails {
  return Object.assign({ version: "test", items: {}, quests: {}, reader: { entries: new Map(), cache: new Map(), npcPlaces: new Map(), npcZones: {}, npcNames: {}, bossDrops: [] }, zones: {} }, fields);
}

export function sampleItem(fields: Partial<Item>): Item {
  return Object.assign({
    id: 1, name: "Sample", quality: "UNCOMMON", slot: "HEAD", itemClass: "Armor", itemSubclass: "Leather",
    itemLevel: 40, requiredLevel: 40, usableLevel: 40, armor: 0, stats: {}, effects: []
  }, fields);
}

export function slotOf(slotKey: string): SlotDefinition {
  const slotDefinition = slotDefinitionByKey(slotKey);
  if (slotDefinition === null) {
    throw new Error("No slot " + slotKey);
  }
  return slotDefinition;
}

export function candidateOf(item: Item, fields?: Partial<Candidate>): Candidate {
  return Object.assign({ item: item, availableLevel: 40, routeLeg: null, gain: 0 }, fields);
}

export function inventoryCharacter(name: string, fields?: Partial<InventoryCharacter>): InventoryCharacter {
  return Object.assign({ name: name, faction: "Horde", ruleset: "Normal", bags: {}, bank: {}, mail: {}, auctions: {}, money: 0, professions: [], classKey: "", writtenAt: 0, mailReadAt: 0 }, fields);
}

export function inventoryOf(characters: InventoryCharacter[]): Inventory {
  const byName: Record<string, InventoryCharacter> = {};
  for (const character of characters) {
    byName[character.name] = character;
  }
  return { characters: byName };
}

export function guideStep(fields: Partial<GuideStep>): GuideStep {
  const step: GuideStep = { recipeId: 0, itemId: null, from: 0, to: 0, crafts: 0, unitCost: 0, cost: 0, color: "orange", reagents: [] };
  return Object.assign(step, fields);
}

export function guideOf(fields: Partial<Guide>): Guide {
  const guide: Guide = { profession: "Tailoring", from: 1, to: 1, steps: [], lessons: [], total: 0, stuckAt: null };
  return Object.assign(guide, fields);
}

export function abbeyParts(questIds: number[]): GuideDungeon[] {
  return [
    { name: "Abbey Crypt", minLevel: 30, areas: ["Old Abbey"], questIds: questIds, instance: "Old Abbey", creatureIds: [101, 102] },
    { name: "Abbey Library", minLevel: 33, areas: ["Old Abbey"], questIds: questIds, instance: "Old Abbey", creatureIds: [201], objectIds: [250] },
    { name: "Abbey Chapel", minLevel: 38, areas: ["Old Abbey"], questIds: questIds, instance: "Old Abbey", creatureIds: [301] }
  ];
}

export function useRecipes(recipes: Recipe[]): void {
  const levels: Record<string, [number, number, number, number]> = {};
  for (const recipe of recipes) {
    levels[recipe.id] = [1, 25, 37, 50];
  }
  window.FOREVER_RECIPES = recipes;
  window.FOREVER_RECIPE_LEVELS = levels;
  window.FOREVER_TRAINING_COSTS = undefined;
}

export function trainerRecipe(recipeId: number, profession: string): Recipe {
  return { id: recipeId, profession: profession, itemId: null, quantity: 1, reagents: [] };
}
