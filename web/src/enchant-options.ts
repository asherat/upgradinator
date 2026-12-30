import "./legacy.ts";
import { materialSupply } from "./craft-access.ts";
import { canBeCrafted, canBeHad, craftingItem, listedAuctionOffer, recipesByItem } from "./crafting-plan.ts";
import type { InventoryCharacter, Recipe, Supply } from "./crafting-plan.ts";
import { enchantText, fitsEnchant, withEnchant } from "./enchants.ts";
import { altHolders, heldStacks, ownHolders } from "./owned-gear.ts";
import { kitPoints, paidPoints, pricePoints } from "./price-worth.ts";
import { priceFor, unitCost } from "./prices.ts";
import { isTaughtByTrainer, patternOf, recipeById } from "./profession-recipes.ts";
import { hasSkill } from "./quest-access.ts";
import { exactItemScore, exactWornScore, isAtLeast, isWorthwhileGain, itemScore } from "./scoring.ts";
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
  copies: number;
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
  value: number;
}

interface Workshop {
  snapshot: Snapshot;
  character: Character;
  alts: InventoryCharacter[];
  folder: FolderData;
  supply: Supply;
}

interface RecipeMaker {
  maker: EnchantMaker;
  onlyUnbound: boolean;
}

type KitWay = Pick<EnchantChoice, "maker" | "cost" | "materials"> & Pick<EnchantOffer, "copies">;

export function savedGold(snapshot: Snapshot, character: Character, folder: FolderData): number | null {
  const [own] = ownHolders(snapshot, character, folder);
  let gold = own?.money || snapshot.money || 0;
  for (const alt of altHolders(snapshot, character, folder)) {
    gold += alt.money;
  }
  if (gold === 0 && typeof snapshot.money !== "number") {
    return null;
  }
  return gold;
}

function workshopOf(snapshot: Snapshot, character: Character, folder: FolderData): Workshop {
  return { snapshot: snapshot, character: character, alts: altHolders(snapshot, character, folder), folder: folder, supply: materialSupply(snapshot, folder) };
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
    const choice: EnchantChoice = { enchantId: enchantId, isKit: false, name: enchantText(enchantId), maker: made.maker, cost: cost, materials: materialsOf(recipe) };
    return { choice: choice, fits: fits, requiredLevel: 0, itemLevel: 0, onlyUnbound: made.onlyUnbound, copies: Infinity };
  });
}

function boughtKit(itemId: number, workshop: Workshop): KitWay | null {
  const offer = listedAuctionOffer(itemId, workshop.supply);
  if (offer === null) {
    return null;
  }
  return { maker: { kind: "auction" }, cost: offer.price, materials: [], copies: Infinity };
}

function craftedKit(recipe: Recipe, workshop: Workshop): KitWay | null {
  const maker = ownMaker(recipe, workshop);
  const cost = materialsCost(recipe, workshop);
  if (maker === null || cost === null) {
    return null;
  }
  return { maker: maker, cost: cost / recipe.quantity, materials: materialsOf(recipe), copies: Infinity };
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

function worthOfKit(itemId: number, cheapest: KitWay | null, workshop: Workshop): number {
  const usual = priceFor(workshop.folder.tsm, itemId)?.usual || 0;
  if (cheapest === null) {
    return usual;
  }
  if (usual === 0) {
    return cheapest.cost;
  }
  return Math.min(cheapest.cost, usual);
}

function kitWays(itemId: number, workshop: Workshop): KitWay[] {
  const cheapest = cheapestKit(itemId, workshop);
  const worth = worthOfKit(itemId, cheapest, workshop);
  const ways = heldStacks(itemId, workshop.snapshot, workshop.character, workshop.folder).map(function heldKit(stack): KitWay {
    return { maker: { kind: "owned", source: stack.source, worth: worth }, cost: 0, materials: [], copies: stack.count };
  });
  if (cheapest !== null) {
    ways.push(cheapest);
  }
  return ways;
}

function hasNeededSkill(kit: EnchantItem, snapshot: Snapshot): boolean {
  return kit.skill === undefined || hasSkill(snapshot, kit.skill[0], kit.skill[1]);
}

function kitOffers(itemId: number, kit: EnchantItem, fits: EnchantFit[], workshop: Workshop): EnchantOffer[] {
  if (!hasNeededSkill(kit, workshop.snapshot)) {
    return [];
  }
  const name = craftingItem(itemId).name;
  return kitWays(itemId, workshop).map(function offerOf(way): EnchantOffer {
    const choice: EnchantChoice = { enchantId: kit.enchant, isKit: true, name: name, maker: way.maker, cost: way.cost, materials: way.materials };
    return { choice: choice, fits: fits, requiredLevel: kit.requiredLevel, itemLevel: kit.itemLevel || 0, onlyUnbound: false, copies: way.copies };
  });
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

export function offersLeft(offers: EnchantOffer[], taken: EnchantChoice[]): EnchantOffer[] {
  return offers.filter(function hasCopyLeft(offer) {
    const used = taken.filter(function isThisOne(choice) {
      return choice === offer.choice;
    });
    return used.length < offer.copies;
  });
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

function canGoOn(offer: EnchantOffer, piece: EnchantablePiece): boolean {
  if (offer.onlyUnbound && piece.isBound) {
    return false;
  }
  return offer.requiredLevel <= piece.wornFromLevel && isHighEnough(piece.item, offer.itemLevel) && fitsEnchant(offer.fits, piece.item);
}

export function isMadeByOthers(choice: EnchantChoice | null): boolean {
  return choice !== null && choice.maker.kind === "other";
}

export function countedOffers(offers: EnchantOffer[], usesOtherEnchanters: boolean): EnchantOffer[] {
  if (usesOtherEnchanters) {
    return offers;
  }
  return offers.filter(function isOwnWay(offer) {
    return !isMadeByOthers(offer.choice);
  });
}

export function isOwnKit(choice: EnchantChoice | null): boolean {
  return choice !== null && choice.maker.kind === "owned";
}

function worthOf(choice: EnchantChoice): number {
  if (choice.maker.kind === "owned") {
    return choice.maker.worth;
  }
  return choice.cost;
}

function troubleOf(choice: EnchantChoice): number {
  if (isMadeByOthers(choice)) {
    return choice.cost * OWN_ENCHANT_PREFERENCE;
  }
  return worthOf(choice);
}

function isOwnCast(choice: EnchantChoice): boolean {
  return !choice.isKit && choice.maker.kind === "self";
}

function pointsFor(choice: EnchantChoice, copper: number, weights: Weights, level: number): number {
  if (choice.isKit || isOwnCast(choice)) {
    return kitPoints(copper, weights, level);
  }
  return paidPoints(copper, weights, level);
}

export function enchantPoints(choice: EnchantChoice, weights: Weights, level: number): number {
  return pointsFor(choice, worthOf(choice), weights, level);
}

export function enchantPointsWithPurchase(choice: EnchantChoice, weights: Weights, level: number): number {
  if (isOwnCast(choice)) {
    return pricePoints(choice.cost, weights);
  }
  return enchantPoints(choice, weights, level);
}

export function troublePoints(choice: EnchantChoice, weights: Weights, level: number): number {
  return pointsFor(choice, troubleOf(choice), weights, level);
}

export function bestWays(piece: EnchantablePiece, offers: EnchantOffer[]): EnchantOffer[] {
  const ways = new Map<number, EnchantOffer>();
  for (const offer of offers) {
    const known = ways.get(offer.choice.enchantId);
    if (canGoOn(offer, piece) && (known === undefined || troubleOf(offer.choice) < troubleOf(known.choice))) {
      ways.set(offer.choice.enchantId, offer);
    }
  }
  return [...ways.values()];
}

export function enchantOptions(piece: EnchantablePiece, offers: EnchantOffer[], weights: Weights, snapshot: Snapshot): EnchantOption[] {
  const score = exactItemScore(piece.item, weights, piece.slotDefinition.key);
  const plainValue = exactWornScore(piece.slotDefinition, snapshot, piece.item, weights);
  const options: EnchantOption[] = [];
  for (const offer of bestWays(piece, offers)) {
    const item = withEnchant(piece.item, offer.choice.enchantId);
    const value = exactWornScore(piece.slotDefinition, snapshot, item, weights);
    const gain = value - plainValue;
    if (isWorthwhileGain(gain, score) && isAtLeast(gain, enchantPoints(offer.choice, weights, piece.wornFromLevel))) {
      options.push({ choice: offer.choice, item: item, value: value });
    }
  }
  return options;
}
