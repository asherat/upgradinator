import "./legacy.ts";
import { materialSupply } from "./craft-access.ts";
import { canBeCrafted, canBeHad, craftingItem, listedAuctionOffer, recipesByItem } from "./crafting-plan.ts";
import type { InventoryCharacter, Recipe, Supply } from "./crafting-plan.ts";
import { enchantText, fitsEnchant, withEnchant } from "./enchants.ts";
import { inventoryInScope } from "./owned-gear.ts";
import { comparePoints, paidPoints } from "./price-worth.ts";
import { unitCost } from "./prices.ts";
import { isTaughtByTrainer, patternOf, recipeById } from "./profession-recipes.ts";
import { hasSkill } from "./quest-access.ts";
import { exactItemScore, gainOverVersion, isAtLeast, isWorthwhileGain, itemScore } from "./scoring.ts";
import { sourceCost } from "./source-costs.ts";
import { knowsRecipe } from "./state.ts";
import type { Character, CraftSource, EnchantChoice, EnchantFit, EnchantItem, EnchantMaker, FolderData, Item, SlotDefinition, Snapshot, Weights } from "./types.ts";

const ENCHANTING = "Enchanting";
const OWN_ENCHANT_PREFERENCE = 1.5;
const BARE_PIECE: Item = { id: 0, name: "", quality: "COMMON", slot: "", itemSubclass: "", armor: 0, stats: {}, effects: [], weapon: { minimumDamage: 0, maximumDamage: 0, speed: 1, damagePerSecond: 0 } };

export interface EnchantOffer {
  choice: EnchantChoice;
  fits: EnchantFit[];
  requiredLevel: number;
  itemLevel: number;
  onlyUnbound: boolean;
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
  folder: FolderData;
  supply: Supply;
}

interface RecipeMaker {
  maker: EnchantMaker;
  onlyUnbound: boolean;
}

type KitWay = Pick<EnchantChoice, "maker" | "cost" | "materials">;

function altsOf(snapshot: Snapshot, character: Character, folder: FolderData): InventoryCharacter[] {
  return inventoryInScope(snapshot, folder).filter(function isAlt(holder) {
    return holder.name !== character.displayName;
  });
}

export function savedGold(snapshot: Snapshot, character: Character, folder: FolderData): number | null {
  const own = inventoryInScope(snapshot, folder).find(function isOwn(holder) {
    return holder.name === character.displayName;
  });
  let gold = own?.money || snapshot.money || 0;
  for (const alt of altsOf(snapshot, character, folder)) {
    gold += alt.money;
  }
  if (gold === 0 && typeof snapshot.money !== "number") {
    return null;
  }
  return gold;
}

function workshopOf(snapshot: Snapshot, character: Character, folder: FolderData): Workshop {
  return { snapshot: snapshot, alts: altsOf(snapshot, character, folder), folder: folder, supply: materialSupply(snapshot, folder) };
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
    return { choice: choice, fits: fits, requiredLevel: 0, itemLevel: 0, onlyUnbound: made.onlyUnbound };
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
  return [{ choice: choice, fits: fits, requiredLevel: kit.requiredLevel, itemLevel: kit.itemLevel || 0, onlyUnbound: false }];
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

export function offersForSlot(slotDefinition: SlotDefinition, offers: EnchantOffer[], weights: Weights): EnchantOffer[] {
  if (slotDefinition.key === "RANGED" && !weights.RANGED_DPS) {
    return [];
  }
  const piece = Object.assign({}, BARE_PIECE, { slot: slotDefinition.itemSlots[0] });
  return offers.filter(function addsSomething(offer) {
    return itemScore(withEnchant(piece, offer.choice.enchantId), weights, slotDefinition.key) > 0;
  });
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

export function isMadeByOthers(choice: EnchantChoice | null): boolean {
  return choice !== null && choice.maker.kind === "other";
}

function troubleOf(offer: EnchantOffer): number {
  if (isMadeByOthers(offer.choice)) {
    return offer.choice.cost * OWN_ENCHANT_PREFERENCE;
  }
  return offer.choice.cost;
}

export function bestWays(piece: EnchantablePiece, offers: EnchantOffer[]): EnchantOffer[] {
  const ways = new Map<number, EnchantOffer>();
  for (const offer of offers) {
    const known = ways.get(offer.choice.enchantId);
    if (canGoOn(offer, piece) && (known === undefined || troubleOf(offer) < troubleOf(known))) {
      ways.set(offer.choice.enchantId, offer);
    }
  }
  return [...ways.values()];
}

function preference(option: EnchantOption): number {
  const worth = option.gain - paidPoints(option.choice.cost);
  if (isMadeByOthers(option.choice)) {
    return worth;
  }
  return worth * OWN_ENCHANT_PREFERENCE;
}

function comparePreference(first: EnchantOption, second: EnchantOption): number {
  return comparePoints(preference(first), preference(second)) || comparePoints(first.gain, second.gain) || first.choice.cost - second.choice.cost;
}

export function enchantOptions(piece: EnchantablePiece, offers: EnchantOffer[], weights: Weights, snapshot: Snapshot): EnchantOption[] {
  const score = exactItemScore(piece.item, weights, piece.slotDefinition.key);
  const options: EnchantOption[] = [];
  for (const offer of bestWays(piece, offers)) {
    const item = withEnchant(piece.item, offer.choice.enchantId);
    const gain = gainOverVersion(piece.slotDefinition, snapshot, item, piece.item, weights);
    if (isWorthwhileGain(gain, score) && isAtLeast(gain, paidPoints(offer.choice.cost))) {
      options.push({ choice: offer.choice, item: item, gain: gain });
    }
  }
  return options.sort(comparePreference);
}
