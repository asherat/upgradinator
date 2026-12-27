import "./legacy.ts";
import { materialSupply } from "./craft-access.ts";
import { canBeCrafted, canBeHad, craftingItem, listedAuctionOffer, recipesByItem } from "./crafting-plan.ts";
import type { InventoryCharacter, Recipe, Supply } from "./crafting-plan.ts";
import { enchantText, fitsEnchant, withEnchant } from "./enchants.ts";
import { inventoryInScope } from "./owned-gear.ts";
import { unitCost } from "./prices.ts";
import { isTaughtByTrainer, patternOf, recipeById } from "./profession-recipes.ts";
import { hasSkill } from "./quest-access.ts";
import { gainOverBaseline, isWorthwhileGain, itemScore, oneDecimal } from "./scoring.ts";
import { sourceCost } from "./source-costs.ts";
import { knowsRecipe } from "./state.ts";
import type { Character, CraftSource, EnchantChoice, EnchantFit, EnchantItem, EnchantMaker, FolderData, Item, SlotDefinition, Snapshot, Weights } from "./types.ts";

const ENCHANTING = "Enchanting";
const OWN_ENCHANT_PREFERENCE = 1.5;
const SCORE_STEPS = 10;
const SCORE_ROUNDING = 1 / SCORE_STEPS;
const BARE_PIECE: Item = { id: 0, name: "", quality: "COMMON", slot: "", itemSubclass: "", armor: 0, stats: {}, effects: [], weapon: { minimumDamage: 0, maximumDamage: 0, speed: 1, damagePerSecond: 0 } };

export interface EnchantOffer {
  choice: EnchantChoice;
  fits: EnchantFit[];
  requiredLevel: number;
  itemLevel: number;
  onlyUnbound: boolean;
  isAffordable: boolean;
}

export interface SlotOffers {
  offers: EnchantOffer[];
  mostAdded: number;
}

export interface EnchantablePiece {
  item: Item;
  slotDefinition: SlotDefinition;
  isBound: boolean;
  wornFromLevel: number;
}

export interface EnchantOption {
  choice: EnchantChoice;
  item: Item;
  gain: number;
}

interface Workshop {
  snapshot: Snapshot;
  alts: InventoryCharacter[];
  gold: number | null;
  folder: FolderData;
  supply: Supply;
}

interface RecipeMaker {
  maker: EnchantMaker;
  onlyUnbound: boolean;
}

type KitWay = Pick<EnchantChoice, "maker" | "cost" | "materials">;

function savedGold(ownGold: number, alts: InventoryCharacter[]): number | null {
  let gold = ownGold;
  for (const alt of alts) {
    gold += alt.money;
  }
  return gold || null;
}

function workshopOf(snapshot: Snapshot, character: Character, folder: FolderData): Workshop {
  const holders = inventoryInScope(snapshot, folder);
  const alts = holders.filter(function isAlt(holder) {
    return holder.name !== character.displayName;
  });
  const own = holders.find(function isOwn(holder) {
    return holder.name === character.displayName;
  });
  const ownGold = own?.money || snapshot.money || 0;
  return { snapshot: snapshot, alts: alts, gold: savedGold(ownGold, alts), folder: folder, supply: materialSupply(snapshot, folder) };
}

function isAffordable(cost: number, workshop: Workshop): boolean {
  return workshop.gold === null || cost <= workshop.gold;
}

function materialsOf(recipe: Recipe): EnchantChoice["materials"] {
  return recipe.reagents.map(function asMaterial([itemId, quantity]) {
    return { id: itemId, quantity: quantity };
  });
}

function materialsCost(recipe: Recipe, workshop: Workshop): number | null {
  const craft: CraftSource = { type: "craft", profession: recipe.profession, recipeId: recipe.id, reagents: materialsOf(recipe) };
  return sourceCost(craft, workshop.snapshot, workshop.folder);
}

function ownMaker(recipe: Recipe, workshop: Workshop): EnchantMaker | null {
  if (knowsRecipe(workshop.snapshot, recipe.profession, recipe.id)) {
    return { kind: "self" };
  }
  const alt = workshop.alts.find(function knowsIt(holder) {
    return knowsRecipe(holder, recipe.profession, recipe.id);
  });
  if (alt === undefined) {
    return null;
  }
  return { kind: "alt", name: alt.name };
}

function hasQuestieSource(itemId: number, folder: FolderData): boolean {
  if (folder.questie === null || !folder.questie.items[itemId]) {
    return false;
  }
  const detail = folder.questie.items[itemId];
  return detail.sources.length > 0 || detail.quests.length > 0;
}

function othersCanLearn(recipe: Recipe, folder: FolderData): boolean {
  const patternId = patternOf(recipe);
  if (patternId === null) {
    return isTaughtByTrainer(recipe);
  }
  return canBeHad(patternId) && (unitCost(folder.tsm, patternId) !== null || hasQuestieSource(patternId, folder));
}

function recipeMakers(recipe: Recipe, workshop: Workshop): RecipeMaker[] {
  const own = ownMaker(recipe, workshop);
  if (own !== null && own.kind === "self") {
    return [{ maker: own, onlyUnbound: false }];
  }
  const makers: RecipeMaker[] = [];
  if (own !== null) {
    makers.push({ maker: own, onlyUnbound: true });
  }
  if (othersCanLearn(recipe, workshop.folder)) {
    makers.push({ maker: { kind: "other" }, onlyUnbound: false });
  }
  return makers;
}

function recipeOffers(recipeId: number, enchantId: number, fits: EnchantFit[], workshop: Workshop): EnchantOffer[] {
  const recipe = recipeById(ENCHANTING, recipeId);
  if (recipe === null || !canBeCrafted(recipe)) {
    return [];
  }
  const cost = materialsCost(recipe, workshop);
  if (cost === null) {
    return [];
  }
  return recipeMakers(recipe, workshop).map(function offerOf(made): EnchantOffer {
    const choice: EnchantChoice = { enchantId: enchantId, name: enchantText(enchantId), maker: made.maker, cost: cost, materials: materialsOf(recipe) };
    return { choice: choice, fits: fits, requiredLevel: 0, itemLevel: 0, onlyUnbound: made.onlyUnbound, isAffordable: isAffordable(cost, workshop) };
  });
}

function boughtKit(itemId: number, workshop: Workshop): KitWay | null {
  const offer = listedAuctionOffer(itemId, workshop.supply);
  if (offer === null) {
    return null;
  }
  return { maker: { kind: "auction" }, cost: offer.price, materials: [] };
}

function craftedKit(recipe: Recipe, workshop: Workshop): KitWay | null {
  const maker = ownMaker(recipe, workshop);
  const cost = materialsCost(recipe, workshop);
  if (maker === null || cost === null) {
    return null;
  }
  return { maker: maker, cost: cost / recipe.quantity, materials: materialsOf(recipe) };
}

function cheapestKit(itemId: number, workshop: Workshop): KitWay | null {
  let cheapest = boughtKit(itemId, workshop);
  for (const recipe of recipesByItem().get(itemId) || []) {
    const crafted = craftedKit(recipe, workshop);
    if (crafted !== null && (cheapest === null || crafted.cost < cheapest.cost)) {
      cheapest = crafted;
    }
  }
  return cheapest;
}

function hasNeededSkill(kit: EnchantItem, snapshot: Snapshot): boolean {
  return kit.skill === undefined || hasSkill(snapshot, kit.skill[0], kit.skill[1]);
}

function kitOffers(itemId: number, kit: EnchantItem, fits: EnchantFit[], workshop: Workshop): EnchantOffer[] {
  const way = cheapestKit(itemId, workshop);
  if (way === null || !hasNeededSkill(kit, workshop.snapshot)) {
    return [];
  }
  const choice: EnchantChoice = Object.assign({ enchantId: kit.enchant, name: craftingItem(itemId).name }, way);
  return [{ choice: choice, fits: fits, requiredLevel: kit.requiredLevel, itemLevel: kit.itemLevel || 0, onlyUnbound: false, isAffordable: isAffordable(way.cost, workshop) }];
}

export function enchantOffers(snapshot: Snapshot, character: Character, folder: FolderData): EnchantOffer[] {
  const data = window.FOREVER_ENCHANTS;
  const offers: EnchantOffer[] = [];
  if (data === undefined) {
    return offers;
  }
  const workshop = workshopOf(snapshot, character, folder);
  for (const [recipeId, [enchantId, fitsIndex]] of Object.entries(data.recipes)) {
    offers.push(...recipeOffers(Number(recipeId), enchantId, data.fits[fitsIndex], workshop));
  }
  for (const [itemId, kit] of Object.entries(data.items)) {
    offers.push(...kitOffers(Number(itemId), kit, data.fits[kit.fits], workshop));
  }
  return offers;
}

export function offersForSlot(slotDefinition: SlotDefinition, offers: EnchantOffer[], weights: Weights): SlotOffers {
  const found: SlotOffers = { offers: [], mostAdded: 0 };
  if (slotDefinition.key === "RANGED" && !weights.RANGED_DPS) {
    return found;
  }
  const piece = Object.assign({}, BARE_PIECE, { slot: slotDefinition.itemSlots[0] });
  for (const offer of offers) {
    const added = itemScore(withEnchant(piece, offer.choice.enchantId), weights, slotDefinition.key);
    if (added > 0 && offer.isAffordable) {
      found.offers.push(offer);
      found.mostAdded = Math.max(found.mostAdded, added + SCORE_ROUNDING);
    }
  }
  return found;
}

function isHighEnough(item: Item, itemLevel: number): boolean {
  return item.itemLevel === undefined || item.itemLevel >= itemLevel;
}

export function canGoOn(offer: EnchantOffer, piece: EnchantablePiece): boolean {
  if (offer.onlyUnbound && piece.isBound) {
    return false;
  }
  return offer.requiredLevel <= piece.wornFromLevel && isHighEnough(piece.item, offer.itemLevel) && fitsEnchant(offer.fits, piece.item);
}

function preference(option: EnchantOption): number {
  const steps = Math.round(option.gain * SCORE_STEPS);
  if (option.choice.maker.kind === "other") {
    return steps;
  }
  return steps * OWN_ENCHANT_PREFERENCE;
}

function comparePreference(first: EnchantOption, second: EnchantOption): number {
  return preference(second) - preference(first) || second.gain - first.gain || first.choice.cost - second.choice.cost;
}

function countedScore(item: Item, piece: EnchantablePiece, weights: Weights, snapshot: Snapshot): number {
  return gainOverBaseline(piece.slotDefinition, snapshot, item, weights, 0);
}

export function enchantOptions(piece: EnchantablePiece, offers: EnchantOffer[], weights: Weights, snapshot: Snapshot): EnchantOption[] {
  const score = itemScore(piece.item, weights, piece.slotDefinition.key);
  const counted = countedScore(piece.item, piece, weights, snapshot);
  const options: EnchantOption[] = [];
  for (const offer of offers) {
    if (!canGoOn(offer, piece)) {
      continue;
    }
    const item = withEnchant(piece.item, offer.choice.enchantId);
    const gain = oneDecimal(countedScore(item, piece, weights, snapshot) - counted);
    if (isWorthwhileGain(gain, score)) {
      options.push({ choice: offer.choice, item: item, gain: gain });
    }
  }
  return options.sort(comparePreference);
}
