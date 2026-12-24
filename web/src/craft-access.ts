import { auctionLearning, favorLearning, goldLearning, trainerLearning } from "./craft-learning.ts";
import type { CraftLearning } from "./craft-learning.ts";
import { canBeMailed, INVENTORY_PLACES } from "./crafting-plan.ts";
import type { InventoryCharacter, Recipe, Supply } from "./crafting-plan.ts";
import { inventoryInScope } from "./owned-gear.ts";
import { factionLetterOf, unitCost } from "./prices.ts";
import { patternOf, recipeById } from "./profession-recipes.ts";
import { questieQuestsForCharacter } from "./quest-access.ts";
import type { QuestieDetails } from "./questie.ts";
import { isTierWithinReach } from "./reputations.ts";
import { knowsRecipe, perkRank, professionOf } from "./state.ts";
import type { CraftSource, FolderData, Item, ItemSource, QuestieItemDetail, QuestieQuest, Snapshot, UnmetNeed } from "./types.ts";

const BOUND_WHEN_GOT = ["ON_ACQUIRE", "QUEST"];

export function isBoundWhenGot(item: Item): boolean {
  return BOUND_WHEN_GOT.indexOf(item.binding || "") !== -1;
}

function canCraftForSelf(item: Item, source: CraftSource, snapshot: Snapshot): boolean {
  return !isBoundWhenGot(item) || professionOf(snapshot, source.profession) !== null;
}

const KNOWN_CRAFT: CraftLearning = { way: "known", price: 0 };

interface CraftAccess {
  learning: CraftLearning | null;
  need: UnmetNeed | null;
}

function knowsCraft(item: Item, source: CraftSource, snapshot: Snapshot, holders: InventoryCharacter[]): boolean {
  if (knowsRecipe(snapshot, source.profession, source.recipeId)) {
    return true;
  }
  if (isBoundWhenGot(item)) {
    return false;
  }
  return holders.some(function holderKnows(holder) {
    return knowsRecipe(holder, source.profession, source.recipeId);
  });
}

function holdsItem(holder: InventoryCharacter, itemId: number): boolean {
  return INVENTORY_PLACES.some(function holdsThere(place) {
    return Boolean(holder[place][itemId]);
  });
}

function heldLearning(item: Item, patternId: number, ownName: string, holders: InventoryCharacter[], folder: FolderData): CraftLearning | null {
  const held = holders.some(function holdsIt(holder) {
    return (canBeMailed(patternId, holder.name, ownName) || !isBoundWhenGot(item)) && holdsItem(holder, patternId);
  });
  if (!held) {
    return null;
  }
  return { way: "held", price: unitCost(folder.tsm, patternId) || 0 };
}

function patternQuests(item: Item, detail: QuestieItemDetail, snapshot: Snapshot, questie: QuestieDetails): QuestieQuest[] {
  if (isBoundWhenGot(item)) {
    return questieQuestsForCharacter(detail, snapshot, questie);
  }
  return detail.quests.filter(function isOwnSide(quest) {
    return quest.faction === null || quest.faction === snapshot.factionType;
  });
}

function questLearning(item: Item, patternId: number, snapshot: Snapshot, folder: FolderData): CraftLearning | null {
  if (folder.questie === null || !folder.questie.items[patternId]) {
    return null;
  }
  const quests = patternQuests(item, folder.questie.items[patternId], snapshot, folder.questie);
  if (quests.length === 0) {
    return null;
  }
  return { way: "quest", price: 0, quest: quests[0].name };
}

function learningWays(item: Item, recipe: Recipe, snapshot: Snapshot, ownName: string, holders: InventoryCharacter[], folder: FolderData): (CraftLearning | null)[] {
  const patternId = patternOf(recipe);
  if (patternId === null) {
    return [trainerLearning(recipe)];
  }
  const supply = materialSupply(snapshot, folder);
  return [heldLearning(item, patternId, ownName, holders, folder), goldLearning(patternId, supply), auctionLearning(patternId, supply), favorLearning(patternId, snapshot.factionType), questLearning(item, patternId, snapshot, folder)];
}

function isLearningWithinReach(learning: CraftLearning, snapshot: Snapshot): boolean {
  return learning.reputation === undefined || isTierWithinReach(snapshot, learning.reputation.factionId, learning.reputation.tier);
}

function firstReachable(ways: (CraftLearning | null)[], snapshot: Snapshot, patternId: number | null): CraftAccess {
  let need: UnmetNeed | null = null;
  for (const learning of ways) {
    if (learning === null) {
      continue;
    }
    if (isLearningWithinReach(learning, snapshot)) {
      return { learning: learning, need: null };
    }
    if (need === null && learning.reputation !== undefined) {
      need = { kind: "source-reputation", factionId: learning.reputation.factionId, tier: learning.reputation.tier };
    }
  }
  if (need === null && patternId !== null) {
    need = { kind: "pattern", itemId: patternId };
  }
  return { learning: null, need: need };
}

export function craftAccess(item: Item, source: CraftSource, snapshot: Snapshot, ownName: string, folder: FolderData): CraftAccess {
  if (!canCraftForSelf(item, source, snapshot)) {
    return { learning: null, need: { kind: "profession", profession: source.profession, level: 0 } };
  }
  const holders = inventoryInScope(snapshot, folder);
  if (knowsCraft(item, source, snapshot, holders)) {
    return { learning: KNOWN_CRAFT, need: null };
  }
  const recipe = recipeById(source.profession, source.recipeId);
  if (recipe === null) {
    return { learning: null, need: null };
  }
  return firstReachable(learningWays(item, recipe, snapshot, ownName, holders, folder), snapshot, patternOf(recipe));
}

export function isCraftSource(source: ItemSource): source is CraftSource {
  return source.type === "craft";
}

export function firstCraftSource(sources: ItemSource[]): CraftSource | null {
  for (const source of sources) {
    if (isCraftSource(source)) {
      return source;
    }
  }
  return null;
}

export function materialSupply(snapshot: Snapshot, folder: FolderData): Supply {
  return { tsm: folder.tsm, questie: folder.questie, factionLetter: factionLetterOf(snapshot.factionType), barteringRank: perkRank(snapshot, "Bartering"), reputations: snapshot.reputations, stock: [], disenchant: null, hasEnchanter: false, usesCooldowns: false };
}
