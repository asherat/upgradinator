import "./legacy.ts";
import type { QuestieDetails } from "./questie.ts";
import type { DisenchantTable, TsmPrices } from "./tsm.ts";
import type { ItemScan } from "./types.ts";
import { discountedVendorPrice, hasLimitedVendorStock, isListed, isVendorSoldFor, isVendorSoldInBulk, preferredOffer, unitCost } from "./prices.ts";
import { entriesFor, keyedCache } from "./keyed-cache.ts";

export const MAX_RECIPE_DEPTH = 6;
export const INVENTORY_PLACES: ("bags" | "bank" | "mail")[] = ["bags", "bank", "mail"];

export const PLACE_NAMES: Record<string, string> = { bags: "bags", bank: "bank", mail: "mailbox" };

export interface Recipe {
  id: number;
  profession: string;
  itemId: number | null;
  quantity: number;
  reagents: [number, number][];
  teachingItemId?: number;
  tools?: number[];
  cooldown?: number;
}

export interface CraftingEntry {
  itemId: number;
  quantity: number;
  forSkill?: boolean;
}

export interface CraftingList {
  entries: CraftingEntry[];
  overrides: Record<string, PlanMode>;
  useInventory: boolean;
  excludedCharacters: string[];
  scope: string | null;
  sharesMaterials: boolean;
}

export type OfferPlace = "vendor" | "auction house";

export interface Offer {
  price: number;
  where: OfferPlace;
}

interface InventoryProfession {
  name: string;
  recipeIds: number[];
}

export interface InventoryCharacter {
  name: string;
  faction: string;
  ruleset: string;
  bags: Record<string, number>;
  bank: Record<string, number>;
  mail: Record<string, number>;
  gearBonusIds?: Record<string, number[][]>;
  unboundGear?: UnboundGear;
  money: number;
  professions: InventoryProfession[];
  classKey: string;
  writtenAt: number;
  mailReadAt: number;
}

export interface UnboundGear {
  bags: Record<string, number[][]>;
  bank: Record<string, number[][]>;
}

export interface Inventory {
  characters: Record<string, InventoryCharacter>;
}

export interface Supply {
  tsm: TsmPrices | null;
  questie: QuestieDetails | null;
  factionLetter: string;
  barteringRank: number;
  reputations: Record<string, number>;
  stock: InventoryCharacter[];
  disenchant: DisenchantTable | null;
  hasEnchanter: boolean;
  usesCooldowns: boolean;
}

export function supplyInputs(supply: Supply): unknown[] {
  const inputs: unknown[] = [supply.tsm, supply.questie, supply.factionLetter, supply.barteringRank, supply.reputations, supply.disenchant, supply.hasEnchanter, supply.usesCooldowns];
  return inputs.concat(supply.stock);
}

export interface Holding {
  character: string;
  place: string;
  count: number;
  usedFirst?: boolean;
  madeInStep?: number;
}

export interface CraftingItem {
  id: number;
  name: string;
  quality: string;
  icon: number | null;
  vendorPrice: number;
}

export type MaterialSource = "ah" | "vendor" | "craft";
export type ChoosableMode = "own" | MaterialSource;
export type PlanMode = ChoosableMode | "buy";

export interface PlanNode {
  itemId: number;
  quantity: number;
  available: number;
  mode: PlanMode;
  taken: Holding[];
  ownUsed: number;
  buyQuantity: number;
  buyOffer: Offer | null;
  craftCount: number;
  recipe: Recipe | null;
  children: PlanNode[];
  cost: number;
  missingPrice: boolean;
  canCraft: boolean;
  vendorTotal: number | null;
  auctionTotal: number | null;
  craftTotal: number | null;
  restCraftTotal: number | null;
  crafter: string | null;
  recommended: PlanMode;
  stockOwner: string | null;
}

export type CrafterLookup = (recipe: Recipe, consumer: string | null) => string | null;

function noOtherCrafter(): string | null {
  return null;
}

export interface PlanOptions {
  crafterName: string;
  crafters: CrafterLookup;
  restChoices: Record<string, PlanMode>;
  ignoredCharacters: string[];
  stockValue?: (itemId: number) => number;
  keptForAlts?: Set<string>;
}

function defaultPlanOptions(crafterName: string): PlanOptions {
  return { crafterName: crafterName, crafters: noOtherCrafter, restChoices: {}, ignoredCharacters: [] };
}

export interface Plan {
  entry: CraftingEntry;
  root: PlanNode;
  readyMadeCost: number | null;
}

export interface ShoppingLine {
  itemId: number;
  quantity: number;
  cost: number;
  offer: Offer | null;
  buyer: string;
}

export interface TakingLine {
  character: string;
  itemId: number;
  places: Record<string, number>;
  count: number;
  recipient: string;
}

export interface PlanTotals {
  shopping: ShoppingLine[];
  taking: TakingLine[];
  professions: string[];
  total: number;
  missing: boolean;
}

type MarketCost = { cost: number; mode: "buy" | "craft"; cheapest: CheapestRecipe | null } | null;
interface CheapestRecipe {
  recipe: Recipe;
  unitCost: number;
}
export type StockPool = Map<number, Holding[]>;

export function defaultCraftingList(): CraftingList {
  return { entries: [], overrides: {}, useInventory: true, excludedCharacters: [], scope: null, sharesMaterials: true };
}

const marketCache = keyedCache<MarketCost>();
const recipeIndex = keyedCache<Recipe[]>();
const leftOutItems = keyedCache<boolean>();

function marketEntries(supply: Supply): Map<number, MarketCost> {
  return entriesFor(marketCache, [supply.tsm, supply.questie, supply.factionLetter, supply.barteringRank, supply.usesCooldowns, window.FOREVER_RECIPES, window.FOREVER_CRAFTING_ITEMS, window.FOREVER_VENDOR_LIMITS, window.FOREVER_LATER_ITEMS, window.FOREVER_ITEM_SCAN]);
}

export function itemIdsThatCantBeHad(scan: ItemScan | undefined, laterItemIds: number[] | undefined): number[] {
  return (laterItemIds || []).concat(scan?.notInGame || []);
}

function leftOutItemIds(): Map<number, boolean> {
  const leftOut = entriesFor(leftOutItems, [window.FOREVER_LATER_ITEMS, window.FOREVER_ITEM_SCAN]);
  if (leftOut.size === 0) {
    for (const itemId of itemIdsThatCantBeHad(window.FOREVER_ITEM_SCAN, window.FOREVER_LATER_ITEMS)) {
      leftOut.set(itemId, true);
    }
  }
  return leftOut;
}

export function canBeHad(itemId: number): boolean {
  return !leftOutItemIds().has(itemId);
}

function usesOnlyItemsThatCanBeHad(recipe: Recipe): boolean {
  return recipe.reagents.every(function reagentCanBeHad(reagent) {
    return canBeHad(reagent[0]);
  });
}

export function canBeCrafted(recipe: Recipe): boolean {
  return (recipe.itemId === null || canBeHad(recipe.itemId)) && usesOnlyItemsThatCanBeHad(recipe);
}

export function recipesByItem(): Map<number, Recipe[]> {
  const recipes = window.FOREVER_RECIPES || [];
  const index = entriesFor(recipeIndex, [recipes, window.FOREVER_LATER_ITEMS, window.FOREVER_ITEM_SCAN]);
  if (index.size === 0) {
    for (const recipe of recipes) {
      if (recipe.itemId === null || !canBeCrafted(recipe)) {
        continue;
      }
      const forItem = index.get(recipe.itemId) || [];
      forItem.push(recipe);
      index.set(recipe.itemId, forItem);
    }
  }
  return index;
}

export function craftingAndPatternItemIds(): number[] {
  const ids = new Set(Object.keys(window.FOREVER_CRAFTING_ITEMS).map(Number));
  for (const recipe of window.FOREVER_RECIPES) {
    if (recipe.teachingItemId) {
      ids.add(recipe.teachingItemId);
    }
  }
  return Array.from(ids);
}

export function craftingItem(itemId: number): CraftingItem {
  const known = window.FOREVER_CRAFTING_ITEMS[itemId];
  if (known) {
    return { id: itemId, name: known.name, quality: known.quality, icon: known.icon, vendorPrice: known.vendorPrice || 0 };
  }
  return { id: itemId, name: nameFromRecipe(itemId) || "Item " + itemId, quality: "COMMON", icon: null, vendorPrice: 0 };
}

function nameFromRecipe(itemId: number): string | null {
  for (const recipe of recipesByItem().get(itemId) || []) {
    const name = (window.FOREVER_RECIPE_NAMES || {})[recipe.id];
    if (name) {
      return name;
    }
  }
  return null;
}

export function stackSize(itemId: number): number {
  return (window.FOREVER_STACK_SIZES || {})[itemId] || 1;
}

export function isBindOnPickup(itemId: number): boolean {
  const known = window.FOREVER_CRAFTING_ITEMS[itemId];
  return Boolean(known && known.bindOnPickup);
}

function discountedVendorOffer(itemId: number, supply: Supply): Offer {
  return { price: discountedVendorPrice(craftingItem(itemId).vendorPrice, supply.barteringRank), where: "vendor" };
}

export function vendorOffer(itemId: number, supply: Supply): Offer | null {
  if (craftingItem(itemId).vendorPrice > 0 && isVendorSoldInBulk(supply.questie, itemId, supply.factionLetter)) {
    return discountedVendorOffer(itemId, supply);
  }
  return null;
}

function singleVendorOffer(itemId: number, supply: Supply): Offer | null {
  if (craftingItem(itemId).vendorPrice > 0 && isVendorSoldFor(supply.questie, itemId, supply.factionLetter)) {
    return discountedVendorOffer(itemId, supply);
  }
  return null;
}

export function limitedVendorOffer(itemId: number, supply: Supply): Offer | null {
  if (hasLimitedVendorStock(itemId, supply.factionLetter)) {
    return singleVendorOffer(itemId, supply);
  }
  return null;
}

function auctionOffer(itemId: number, supply: Supply): Offer | null {
  const auctionPrice = unitCost(supply.tsm, itemId);
  if (auctionPrice !== null && auctionPrice > 0 && !isBindOnPickup(itemId)) {
    return { price: auctionPrice, where: "auction house" };
  }
  return null;
}

export function listedAuctionOffer(itemId: number, supply: Supply): Offer | null {
  if (!isListed(supply.tsm, itemId)) {
    return null;
  }
  return auctionOffer(itemId, supply);
}

export function buyOffer(itemId: number, supply: Supply): Offer | null {
  const vendor = vendorOffer(itemId, supply);
  if (vendor !== null) {
    return vendor;
  }
  return auctionOffer(itemId, supply);
}

export function buyOneOffer(itemId: number, supply: Supply): Offer | null {
  return preferredOffer(singleVendorOffer(itemId, supply), auctionOffer(itemId, supply));
}

export function buyOneListedOffer(itemId: number, supply: Supply): Offer | null {
  return preferredOffer(singleVendorOffer(itemId, supply), listedAuctionOffer(itemId, supply));
}

interface ItemMarket {
  vendor: Offer | null;
  auction: Offer | null;
  cost: MarketCost;
}

function usualOffer(market: ItemMarket): Offer | null {
  return market.vendor || market.auction;
}

function offerForMode(mode: PlanMode, market: ItemMarket): Offer | null {
  if (mode === "vendor" && market.vendor !== null) {
    return market.vendor;
  }
  if (mode === "ah" && market.auction !== null) {
    return market.auction;
  }
  return usualOffer(market);
}

function canStillCraft(itemId: number, depth: number, path: number[]): boolean {
  return depth < MAX_RECIPE_DEPTH && path.indexOf(itemId) === -1;
}

export function isOnAnUnusedCooldown(recipe: Recipe, supply: Supply): boolean {
  return Boolean(recipe.cooldown) && !supply.usesCooldowns;
}

function cheaperWay(offer: Offer | null, recipe: CheapestRecipe | null): MarketCost {
  let best: MarketCost = null;
  if (offer !== null) {
    best = { cost: offer.price, mode: "buy", cheapest: recipe };
  }
  if (recipe !== null && (best === null || recipe.unitCost < best.cost)) {
    best = { cost: recipe.unitCost, mode: "craft", cheapest: recipe };
  }
  return best;
}

function materialWay(offer: Offer | null, recipe: CheapestRecipe | null, supply: Supply): MarketCost {
  if (offer !== null && recipe !== null && isOnAnUnusedCooldown(recipe.recipe, supply)) {
    return { cost: offer.price, mode: "buy", cheapest: recipe };
  }
  return cheaperWay(offer, recipe);
}

function marketUnitCost(itemId: number, depth: number, path: number[], supply: Supply): MarketCost {
  const known = marketEntries(supply);
  if (canStillCraft(itemId, depth, path) && known.has(itemId)) {
    return known.get(itemId) || null;
  }
  const best = materialWay(buyOffer(itemId, supply), cheapestRecipe(itemId, depth, path, supply), supply);
  if (depth === 0) {
    known.set(itemId, best);
  }
  return best;
}

function materialMarket(itemId: number, depth: number, path: number[], supply: Supply): ItemMarket {
  return { vendor: vendorOffer(itemId, supply), auction: auctionOffer(itemId, supply), cost: marketUnitCost(itemId, depth, path, supply) };
}

function finishedItemMarket(itemId: number, supply: Supply): ItemMarket {
  const market: ItemMarket = { vendor: vendorOffer(itemId, supply), auction: listedAuctionOffer(itemId, supply), cost: null };
  market.cost = cheaperWay(usualOffer(market), cheapestRecipe(itemId, 0, [], supply));
  return market;
}

export function marketCost(itemId: number, supply: Supply): number | null {
  const market = marketUnitCost(itemId, 0, [], supply);
  if (market === null) {
    return null;
  }
  return market.cost;
}

export function isCheaperToCraft(itemId: number, supply: Supply): boolean {
  const market = marketUnitCost(itemId, 0, [], supply);
  return market !== null && market.mode === "craft";
}

export function cheapestRecipeFor(itemId: number, supply: Supply): Recipe | null {
  const market = marketUnitCost(itemId, 0, [], supply);
  if (market === null || market.cheapest === null) {
    return null;
  }
  return market.cheapest.recipe;
}

function isBetterRecipe(option: CheapestRecipe, best: CheapestRecipe | null, supply: Supply): boolean {
  if (best === null) {
    return true;
  }
  const waits = isOnAnUnusedCooldown(option.recipe, supply);
  if (waits !== isOnAnUnusedCooldown(best.recipe, supply)) {
    return !waits;
  }
  return option.unitCost < best.unitCost;
}

function cheapestRecipe(itemId: number, depth: number, path: number[], supply: Supply): CheapestRecipe | null {
  const recipes = recipesByItem().get(itemId);
  if (!recipes || !canStillCraft(itemId, depth, path)) {
    return null;
  }
  const nextPath = path.concat([itemId]);
  let best: CheapestRecipe | null = null;
  for (const recipe of recipes) {
    let total = 0;
    let complete = true;
    for (const reagent of recipe.reagents) {
      const reagentCost = marketUnitCost(reagent[0], depth + 1, nextPath, supply);
      if (reagentCost === null) {
        complete = false;
        break;
      }
      total += reagentCost.cost * reagent[1];
    }
    const option = { recipe: recipe, unitCost: total / recipe.quantity };
    if (complete && isBetterRecipe(option, best, supply)) {
      best = option;
    }
  }
  return best;
}

interface NodeRecipe {
  cheapest: CheapestRecipe | null;
  recipe: Recipe | null;
  recommended: PlanMode;
}

function anyRecipe(itemId: number, cheapest: CheapestRecipe | null, depth: number, path: number[]): Recipe | null {
  if (cheapest !== null) {
    return cheapest.recipe;
  }
  const recipes = recipesByItem().get(itemId);
  if (!recipes || !canStillCraft(itemId, depth, path)) {
    return null;
  }
  return recipes[0];
}

function nodeRecipe(itemId: number, market: ItemMarket, depth: number, path: number[], supply: Supply): NodeRecipe {
  const cheapest = cheapestRecipe(itemId, depth, path, supply);
  const recipe = anyRecipe(itemId, cheapest, depth, path);
  return { cheapest: cheapest, recipe: recipe, recommended: remainderMode(market.cost, recipe) };
}

function sendersFirst(holdings: Holding[], first: string): Holding[] {
  const totals = new Map<string, number>();
  for (const holding of holdings) {
    totals.set(holding.character, (totals.get(holding.character) || 0) + holding.count);
  }
  function senderRank(holding: Holding): number {
    if (holding.character === first) {
      return Number.MAX_SAFE_INTEGER;
    }
    return totals.get(holding.character) || 0;
  }
  function compareSenders(one: Holding, other: Holding): number {
    return senderRank(other) - senderRank(one);
  }
  return holdings.slice().sort(compareSenders);
}

export function isIgnoredCharacter(name: string, crafterName: string, ignoredCharacters: string[]): boolean {
  return name !== crafterName && ignoredCharacters.indexOf(name) !== -1;
}

export function canBeMailed(itemId: number, holder: string, crafterName: string): boolean {
  return holder === crafterName || !isBindOnPickup(itemId);
}

export function createStockPool(crafterName: string, ignoredCharacters: string[], supply: Supply): StockPool {
  const pool: StockPool = new Map();
  for (const character of supply.stock) {
    if (isIgnoredCharacter(character.name, crafterName, ignoredCharacters)) {
      continue;
    }
    for (const place of INVENTORY_PLACES) {
      for (const itemId of Object.keys(character[place])) {
        const numericId = Number(itemId);
        if (!canBeMailed(numericId, character.name, crafterName)) {
          continue;
        }
        const holdings = pool.get(numericId) || [];
        holdings.push({ character: character.name, place: place, count: character[place][itemId] });
        pool.set(numericId, holdings);
      }
    }
  }
  for (const [itemId, holdings] of pool) {
    pool.set(itemId, sendersFirst(holdings, crafterName));
  }
  return pool;
}

export function stockAvailable(pool: StockPool, itemId: number): number {
  let total = 0;
  for (const holding of pool.get(itemId) || []) {
    total += holding.count;
  }
  return total;
}

export const MADE_EARLIER = "made earlier";

function takingRank(holding: Holding): number {
  if (holding.usedFirst === true) {
    return 0;
  }
  if (holding.character === MADE_EARLIER) {
    return 1;
  }
  return 2;
}

function compareTakingRanks(one: Holding, other: Holding): number {
  return takingRank(one) - takingRank(other);
}

function takeFromStock(pool: StockPool, itemId: number, quantity: number, owner: string | null): Holding[] {
  const taken: Holding[] = [];
  let remaining = quantity;
  let holdings = pool.get(itemId) || [];
  if (owner !== null) {
    holdings = sendersFirst(holdings, owner);
  }
  holdings = holdings.slice().sort(compareTakingRanks);
  for (const holding of holdings) {
    if (remaining === 0) {
      break;
    }
    const amount = Math.min(holding.count, remaining);
    if (amount > 0) {
      holding.count -= amount;
      remaining -= amount;
      taken.push({ character: holding.character, place: holding.place, count: amount });
    }
  }
  return taken;
}

function remainderMode(cost: MarketCost, recipe: Recipe | null): PlanMode {
  if (cost !== null) {
    return cost.mode;
  }
  if (recipe !== null) {
    return "craft";
  }
  return "buy";
}

function plannersRest(known: NodeRecipe, rest: number, market: ItemMarket, supply: Supply): PlanMode {
  if (known.recommended === "craft" && isWholeBatchDearerThanBuying(rest, known.cheapest, usualOffer(market), supply)) {
    return "buy";
  }
  return known.recommended;
}

function defaultMode(available: number, known: NodeRecipe): PlanMode {
  if (available > 0) {
    return "own";
  }
  return known.recommended;
}

function totalFor(offer: Offer | null, quantity: number): number | null {
  if (offer === null) {
    return null;
  }
  return offer.price * quantity;
}

function emptyNode(itemId: number, quantity: number, available: number, mode: PlanMode, known: NodeRecipe): PlanNode {
  return {
    itemId: itemId,
    quantity: quantity,
    available: available,
    mode: mode,
    taken: [],
    ownUsed: 0,
    buyQuantity: 0,
    buyOffer: null,
    craftCount: 0,
    recipe: null,
    children: [],
    cost: 0,
    missingPrice: false,
    canCraft: known.recipe !== null,
    vendorTotal: null,
    auctionTotal: null,
    craftTotal: null,
    restCraftTotal: null,
    crafter: null,
    recommended: known.recommended,
    stockOwner: null
  };
}

interface Planning {
  pool: StockPool;
  overrides: Record<string, PlanMode>;
  options: PlanOptions;
  supply: Supply;
}

function makerOf(recipe: Recipe, owner: string | null, options: PlanOptions): string | null {
  const crafter = options.crafters(recipe, owner);
  if (crafter === null && owner !== null) {
    return options.crafterName;
  }
  return crafter;
}

function craftRemainder(node: PlanNode, remaining: number, recipe: Recipe, depth: number, path: number[], planning: Planning): void {
  node.recipe = recipe;
  node.craftCount = Math.ceil(remaining / recipe.quantity);
  node.crafter = makerOf(recipe, node.stockOwner, planning.options);
  const nextPath = path.concat([node.itemId]);
  for (const reagent of recipe.reagents) {
    const market = materialMarket(reagent[0], depth + 1, nextPath, planning.supply);
    const child = planNode(reagent[0], reagent[1] * node.craftCount, market, depth + 1, nextPath, node.crafter, planning);
    node.children.push(child);
    node.cost += child.cost;
    node.missingPrice = node.missingPrice || child.missingPrice;
  }
}

function partBatchCost(itemId: number, quantity: number, path: number[], supply: Supply): number | null {
  const market = marketUnitCost(itemId, path.length, path, supply);
  if (market === null) {
    return null;
  }
  if (market.mode !== "craft" || market.cheapest === null) {
    return market.cost * quantity;
  }
  const crafted = batchesCost(market.cheapest, quantity, path.concat([itemId]), supply);
  const offer = buyOffer(itemId, supply);
  if (offer !== null && offer.price * quantity < crafted) {
    return offer.price * quantity;
  }
  return crafted;
}

function batchesCost(cheapest: CheapestRecipe, quantity: number, path: number[], supply: Supply): number {
  const batches = Math.ceil(quantity / cheapest.recipe.quantity);
  let total = 0;
  for (const [reagentId, count] of cheapest.recipe.reagents) {
    const part = partBatchCost(reagentId, count * batches, path, supply);
    if (part === null) {
      return cheapest.unitCost * cheapest.recipe.quantity * batches;
    }
    total += part;
  }
  return total;
}

function wholeBatchCost(cheapest: CheapestRecipe, quantity: number, supply: Supply): number {
  return batchesCost(cheapest, quantity, [cheapest.recipe.itemId as number], supply);
}

function isWholeBatchDearerThanBuying(quantity: number, cheapest: CheapestRecipe | null, offer: Offer | null, supply: Supply): boolean {
  if (cheapest === null || offer === null || quantity <= 0) {
    return false;
  }
  return offer.price * quantity < wholeBatchCost(cheapest, quantity, supply);
}

function followsChoice(itemId: number, overrides: Record<string, PlanMode>, options: PlanOptions, known: NodeRecipe): boolean {
  const chosen = options.restChoices[itemId];
  if (overrides[itemId] !== undefined || chosen === undefined) {
    return false;
  }
  return chosen !== "craft" || known.recipe !== null;
}

function startMode(itemId: number, available: number, overrides: Record<string, PlanMode>, known: NodeRecipe): PlanMode {
  const mode = overrides[itemId] || defaultMode(available, known);
  if (mode === "craft" && known.recipe === null) {
    return defaultMode(available, known);
  }
  return mode;
}

function addOfferTotals(node: PlanNode, market: ItemMarket): void {
  node.vendorTotal = totalFor(market.vendor, node.quantity);
  node.auctionTotal = totalFor(market.auction, node.quantity);
}

function takeOwnStock(node: PlanNode, pool: StockPool, owner: string | null): number {
  if (node.mode !== "own" && node.mode !== "buy") {
    return node.quantity;
  }
  node.ownUsed = Math.min(node.available, node.quantity);
  node.taken = takeFromStock(pool, node.itemId, node.ownUsed, owner);
  return node.quantity - node.ownUsed;
}

function restMode(node: PlanNode, isChosen: boolean, options: PlanOptions): PlanMode {
  let howToGetRest = node.mode;
  if (node.mode === "own") {
    howToGetRest = node.recommended;
  }
  if (isChosen) {
    howToGetRest = options.restChoices[node.itemId];
  }
  return howToGetRest;
}

function buyRemainder(node: PlanNode, remaining: number, howToGetRest: PlanMode, market: ItemMarket): void {
  node.buyQuantity = remaining;
  node.buyOffer = offerForMode(howToGetRest, market);
  if (node.buyOffer === null) {
    node.missingPrice = true;
  } else {
    node.cost = node.buyOffer.price * remaining;
  }
}

function heldUnitValue(holding: Holding, itemId: number, stockValue: (itemId: number) => number): number {
  if (takingRank(holding) < 2) {
    return 0;
  }
  return stockValue(itemId);
}

function heldReagentCost(itemId: number, needed: number, planning: Planning, stockValue: (itemId: number) => number): number | null {
  let left = needed;
  let cost = 0;
  for (const holding of (planning.pool.get(itemId) || []).slice().sort(compareTakingRanks)) {
    const taken = Math.min(left, holding.count);
    cost += taken * heldUnitValue(holding, itemId, stockValue);
    left -= taken;
  }
  if (left <= 0) {
    return cost;
  }
  const unit = marketCost(itemId, planning.supply);
  if (unit === null) {
    return null;
  }
  return cost + left * unit;
}

function craftCostWithStock(recipe: Recipe, quantity: number, planning: Planning, stockValue: (itemId: number) => number): number | null {
  const batches = Math.ceil(quantity / recipe.quantity);
  let cost = 0;
  for (const [reagentId, count] of recipe.reagents) {
    const reagentCost = heldReagentCost(reagentId, count * batches, planning, stockValue);
    if (reagentCost === null) {
      return null;
    }
    cost += reagentCost;
  }
  return cost;
}

function usesHeldMaterials(recipe: Recipe, planning: Planning): boolean {
  return recipe.reagents.some(function isHeld(reagent) {
    return stockAvailable(planning.pool, reagent[0]) > 0;
  });
}

function heldCraftTotal(cheapest: CheapestRecipe | null, quantity: number, planning: Planning): number | null {
  const stockValue = planning.options.stockValue;
  if (stockValue === undefined || cheapest === null || quantity <= 0 || !usesHeldMaterials(cheapest.recipe, planning)) {
    return null;
  }
  const total = craftCostWithStock(cheapest.recipe, quantity, planning, stockValue);
  if (total === null) {
    return null;
  }
  return Math.min(total, wholeBatchCost(cheapest, quantity, planning.supply));
}

function craftTotalFor(quantity: number, cheapest: CheapestRecipe | null, planning: Planning): number | null {
  if (cheapest === null) {
    return null;
  }
  const heldTotal = heldCraftTotal(cheapest, quantity, planning);
  if (heldTotal !== null) {
    return heldTotal;
  }
  return wholeBatchCost(cheapest, quantity, planning.supply);
}

function withHeldMaterials(known: NodeRecipe, heldTotal: number | null, quantity: number, market: ItemMarket): PlanMode {
  const offer = usualOffer(market);
  if (heldTotal === null || known.recommended === "craft" || offer === null || heldTotal >= offer.price * quantity) {
    return known.recommended;
  }
  return "craft";
}

function isBoughtForOwner(recipe: Recipe, owner: string | null, market: ItemMarket, options: PlanOptions): boolean {
  return owner !== null && usualOffer(market) !== null && options.crafters(recipe, owner) === null;
}

export function holdingKey(itemId: number, character: string): string {
  return itemId + "|" + character;
}

function stockFor(itemId: number, owner: string | null, planning: Planning): StockPool {
  const { crafterName, keptForAlts } = planning.options;
  const holdings = planning.pool.get(itemId) || [];
  return new Map([[itemId, holdings.filter(function canTake(holding) {
    if (owner === null) {
      return keptForAlts === undefined || !keptForAlts.has(holdingKey(itemId, holding.character));
    }
    return owner !== crafterName || holding.character === owner || takingRank(holding) < 2;
  })]]);
}

function planNode(itemId: number, quantity: number, market: ItemMarket, depth: number, path: number[], owner: string | null, planning: Planning): PlanNode {
  const pool = stockFor(itemId, owner, planning);
  const available = stockAvailable(pool, itemId);
  const known = nodeRecipe(itemId, market, depth, path, planning.supply);
  const rest = quantity - Math.min(available, quantity);
  known.recommended = plannersRest(known, rest, market, planning.supply);
  const heldTotal = heldCraftTotal(known.cheapest, rest, planning);
  known.recommended = withHeldMaterials(known, heldTotal, rest, market);
  const node = emptyNode(itemId, quantity, available, startMode(itemId, available, planning.overrides, known), known);
  node.stockOwner = owner;
  const isChosen = followsChoice(itemId, planning.overrides, planning.options, known);
  addOfferTotals(node, market);
  node.craftTotal = craftTotalFor(quantity, known.cheapest, planning);
  const remaining = takeOwnStock(node, pool, owner);
  node.restCraftTotal = craftTotalFor(remaining, known.cheapest, planning);
  const howToGetRest = restMode(node, isChosen, planning.options);
  if (remaining === 0) {
    return node;
  }
  if (howToGetRest === "craft" && !isBoughtForOwner(known.recipe as Recipe, owner, market, planning.options)) {
    craftRemainder(node, remaining, known.recipe as Recipe, depth, path, planning);
    return node;
  }
  buyRemainder(node, remaining, howToGetRest, market);
  return node;
}

function planEntry(entry: CraftingEntry, market: ItemMarket, planning: Planning): Plan {
  const root = planNode(entry.itemId, entry.quantity, market, 0, [], null, planning);
  return { entry: entry, root: root, readyMadeCost: totalFor(usualOffer(market), entry.quantity - root.ownUsed) };
}

export function planEntries(entries: CraftingEntry[], pool: StockPool, overrides: Record<string, PlanMode>, options: PlanOptions, supply: Supply): Plan[] {
  const planning: Planning = { pool: pool, overrides: overrides, options: options, supply: supply };
  return entries.map(function planned(entry) {
    return planEntry(entry, materialMarket(entry.itemId, 0, [], supply), planning);
  });
}

export function spareCount(node: PlanNode): number {
  if (node.recipe === null || node.craftCount === 0) {
    return 0;
  }
  return node.craftCount * node.recipe.quantity - (node.quantity - node.ownUsed);
}

export function keepSpareParts(pool: StockPool, plans: Plan[], place: string): void {
  for (const plan of plans) {
    for (const node of collectNodes(plan.root, [])) {
      const spare = spareCount(node);
      if (spare > 0) {
        const holdings = pool.get(node.itemId) || [];
        holdings.push({ character: MADE_EARLIER, place: place, count: spare });
        pool.set(node.itemId, holdings);
      }
    }
  }
}

export function madeEarlierUsed(node: PlanNode): number {
  let count = 0;
  for (const taken of node.taken) {
    if (taken.character === MADE_EARLIER) {
      count += taken.count;
    }
  }
  return count;
}

export function recommendedSource(node: PlanNode): MaterialSource {
  if (node.recommended === "craft") {
    return "craft";
  }
  if (node.vendorTotal !== null) {
    return "vendor";
  }
  return "ah";
}

export function chosenSource(node: PlanNode): MaterialSource | null {
  if (node.craftCount > 0) {
    return "craft";
  }
  if (node.buyQuantity > 0 && node.buyOffer !== null && node.buyOffer.where === "vendor") {
    return "vendor";
  }
  if (node.buyQuantity > 0) {
    return "ah";
  }
  return null;
}

export function sourceTotal(node: PlanNode, source: MaterialSource): number | null {
  if (source === "vendor") {
    return node.vendorTotal;
  }
  if (source === "ah") {
    return node.auctionTotal;
  }
  return node.craftTotal;
}

function roundedTotal(total: number | null): number | null {
  if (total === null) {
    return null;
  }
  return Math.round(total);
}

export function craftRecipeOf(node: PlanNode, supply: Supply): Recipe | null {
  return node.recipe || cheapestRecipeFor(node.itemId, supply);
}

export function restTotal(node: PlanNode, source: MaterialSource): number | null {
  if (source === "craft") {
    return roundedTotal(node.restCraftTotal);
  }
  const total = sourceTotal(node, source);
  if (total === null) {
    return null;
  }
  return Math.round(total * (node.quantity - node.ownUsed) / node.quantity);
}

export function isReadyMade(plan: Plan): boolean {
  return plan.root.recipe === null && madeEarlierUsed(plan.root) === 0;
}

function entryPick(picks: Record<string, PlanMode>, itemId: number): Record<string, PlanMode> {
  const pick: Record<string, PlanMode> = {};
  if (picks[itemId] !== undefined) {
    pick[itemId] = picks[itemId];
  }
  return pick;
}

function materialPicks(picks: Record<string, PlanMode>): Record<string, PlanMode> {
  const rest: Record<string, PlanMode> = {};
  for (const itemId of Object.keys(picks)) {
    if (picks[itemId] !== "own") {
      rest[itemId] = picks[itemId];
    }
  }
  return rest;
}

function plannedInOrder(list: CraftingList, order: number[], crafterName: string, supply: Supply): Plan[] {
  const options = Object.assign(defaultPlanOptions(crafterName), { restChoices: materialPicks(list.overrides) });
  const sharedPool = createStockPool(crafterName, options.ignoredCharacters, supply);
  const byPosition = new Map<number, Plan>();
  order.forEach(function planAt(position, step) {
    let pool = sharedPool;
    if (!list.sharesMaterials) {
      pool = createStockPool(crafterName, options.ignoredCharacters, supply);
    }
    const entry = list.entries[position];
    const plan = planEntry(entry, finishedItemMarket(entry.itemId, supply), { pool: pool, overrides: entryPick(list.overrides, entry.itemId), options: options, supply: supply });
    keepSpareParts(pool, [plan], String(step));
    byPosition.set(position, plan);
  });
  return Array.from(list.entries.keys(), function planOf(position) {
    return byPosition.get(position) as Plan;
  });
}

function readyMadeFirst(plans: Plan[]): number[] {
  const readyMade: number[] = [];
  const crafted: number[] = [];
  plans.forEach(function sortInto(plan, position) {
    if (isReadyMade(plan)) {
      readyMade.push(position);
    } else {
      crafted.push(position);
    }
  });
  return readyMade.concat(crafted);
}

function isListOrder(order: number[]): boolean {
  return order.every(function isInPlace(position, step) {
    return position === step;
  });
}

export function planList(list: CraftingList, crafterName: string, supply: Supply): Plan[] {
  const plans = plannedInOrder(list, Array.from(list.entries.keys()), crafterName, supply);
  const shownOrder = readyMadeFirst(plans);
  if (!list.sharesMaterials || isListOrder(shownOrder)) {
    return plans;
  }
  return plannedInOrder(list, shownOrder, crafterName, supply);
}

export function planListForTotals(list: CraftingList, plans: Plan[], crafterName: string, supply: Supply): Plan[] {
  if (list.sharesMaterials) {
    return plans;
  }
  return planList(Object.assign({}, list, { sharesMaterials: true }), crafterName, supply);
}

export function collectNodes(node: PlanNode, collected: PlanNode[]): PlanNode[] {
  collected.push(node);
  for (const child of node.children) {
    collectNodes(child, collected);
  }
  return collected;
}

export function aggregatePlans(plans: Plan[]): PlanTotals {
  const shopping = new Map<string, ShoppingLine>();
  const taking = new Map<string, TakingLine>();
  const professions = new Set<string>();
  let total = 0;
  let missing = false;
  for (const plan of plans) {
    total += plan.root.cost;
    missing = missing || plan.root.missingPrice;
    for (const node of collectNodes(plan.root, [])) {
      if (node.buyQuantity > 0) {
        const buyer = node.stockOwner || "";
        const shoppingKey = node.itemId + "|" + buyer;
        const line = shopping.get(shoppingKey) || { itemId: node.itemId, quantity: 0, cost: 0, offer: node.buyOffer, buyer: buyer };
        line.quantity += node.buyQuantity;
        line.cost += node.cost;
        shopping.set(shoppingKey, line);
      }
      for (const taken of node.taken) {
        if (taken.character === node.stockOwner || taken.character === MADE_EARLIER) {
          continue;
        }
        const recipient = node.stockOwner || "";
        const key = taken.character + "|" + node.itemId + "|" + recipient;
        const line = taking.get(key) || { character: taken.character, itemId: node.itemId, places: {}, count: 0, recipient: recipient };
        line.count += taken.count;
        line.places[taken.place] = (line.places[taken.place] || 0) + taken.count;
        taking.set(key, line);
      }
      if (node.recipe !== null) {
        professions.add(node.recipe.profession);
      }
    }
  }
  return { shopping: Array.from(shopping.values()), taking: Array.from(taking.values()), professions: Array.from(professions), total: total, missing: missing };
}
