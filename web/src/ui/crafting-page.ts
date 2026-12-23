import "../legacy.ts";
import { aggregatePlans, canBeHad, chosenSource, collectNodes, craftingItem, isBindOnPickup, isReadyMade, madeEarlierUsed, planList, planListForTotals, recipesByItem, recommendedSource, restTotal, sourceTotal, spareCount } from "../crafting-plan.ts";
import { crafting, saveCraftingList } from "./crafting-settings.ts";
import { crafterInScope, currentSupply, inventoryCharactersInScope, snapshotsInScope } from "./price-scope.ts";
import { classIconUrl, qualityClass } from "../prices.ts";
import type { ChoosableMode, CraftingEntry, InventoryCharacter, MaterialSource, Plan, PlanNode, PlanTotals, Recipe, ShoppingLine, Supply, TakingLine } from "../crafting-plan.ts";
import { takingPlaces } from "./inventory-text.ts";
import type { ExportLine } from "./shopping-export.ts";
import { classKeyOf, knowsRecipe, professionOf, setStatus, state } from "../state.ts";
import { recipeSource } from "./recipe-sources.ts";
import type { RecipeSourceView } from "./recipe-sources.ts";
import { nameClassOf, nameOf } from "./character-choice.ts";
import { firstNameOf } from "../addon.ts";
import { learnCost } from "../profession-recipes.ts";
import { countedChoice, pricedChoice } from "./material-choice.ts";
import type { MaterialChoice } from "./material-choice.ts";

function pressedMode(node: PlanNode): ChoosableMode {
  if (node.mode === "own" || node.mode === "craft") {
    return node.mode;
  }
  if (node.buyOffer !== null && node.buyOffer.where === "vendor") {
    return "vendor";
  }
  return "ah";
}

function plannersPick(node: PlanNode): ChoosableMode {
  if (node.available > 0) {
    return "own";
  }
  return recommendedSource(node);
}

function modeChoice(node: PlanNode, mode: ChoosableMode): MaterialChoice {
  const facts = { mode: mode, pressed: pressedMode(node) === mode, recommended: plannersPick(node) === mode, crafter: null };
  if (mode === "own") {
    return countedChoice(facts, node.available);
  }
  return pricedChoice(facts, sourceTotal(node, mode));
}

function materialChoice(node: PlanNode, source: MaterialSource, supply: Supply): MaterialChoice {
  const facts = { mode: source, pressed: chosenSource(node) === source, recommended: recommendedSource(node) === source, crafter: null };
  return pricedChoice(facts, restTotal(node, source, supply));
}

function buyableSources(node: PlanNode): MaterialSource[] {
  const sources: MaterialSource[] = [];
  if (node.vendorTotal !== null) {
    sources.push("vendor");
  }
  if (node.auctionTotal !== null) {
    sources.push("ah");
  }
  if (node.canCraft) {
    sources.push("craft");
  }
  return sources;
}

export function materialModeChoices(node: PlanNode): MaterialChoice[] {
  if (node.quantity - node.ownUsed <= 0) {
    return [];
  }
  const supply = currentSupply();
  return buyableSources(node).map(function choiceFor(source) {
    return materialChoice(node, source, supply);
  });
}

export function modeChoices(node: PlanNode): MaterialChoice[] {
  const modes: ChoosableMode[] = [];
  if (node.available > 0) {
    modes.push("own");
  }
  return modes.concat(buyableSources(node)).map(function choiceFor(mode) {
    return modeChoice(node, mode);
  });
}

export function nodeExplanation(node: PlanNode): string {
  const parts: string[] = [];
  const leftOver = madeEarlierUsed(node);
  if (leftOver > 0) {
    parts.push("use " + leftOver + " left over from above");
  }
  if (node.ownUsed > leftOver) {
    parts.push("use " + (node.ownUsed - leftOver) + " you have");
  }
  if (node.craftCount > 0 && node.recipe !== null) {
    let craftText = "craft " + node.craftCount + "×";
    if (node.recipe.quantity > 1) {
      craftText += " (makes " + node.recipe.quantity + " each)";
    }
    parts.push(craftText);
  }
  const spare = spareCount(node);
  if (spare > 0) {
    parts.push(spare + " left over");
  }
  if (node.buyQuantity > 0) {
    if (node.buyOffer === null) {
      parts.push("buy " + node.buyQuantity + ", no price known");
    } else {
      parts.push("buy " + node.buyQuantity + " from the " + node.buyOffer.where);
    }
  }
  if (node.available > 0 && node.ownUsed === 0) {
    parts.push("you have " + node.available);
  }
  return parts.join(" · ");
}

interface Verdict {
  readyMade: number | null;
  saving: number;
  loss: number;
}

function planVerdict(plan: Plan): Verdict {
  const verdict: Verdict = { readyMade: plan.readyMadeCost, saving: 0, loss: 0 };
  if (plan.readyMadeCost === null || plan.root.missingPrice) {
    return verdict;
  }
  const difference = plan.readyMadeCost - plan.root.cost;
  if (difference > 0) {
    verdict.saving = difference;
  } else if (difference < 0) {
    verdict.loss = -difference;
  }
  return verdict;
}

interface EntryVerdict {
  isForSale: boolean;
  readyMade: number;
  hasSaving: boolean;
  saving: number;
  hasLoss: boolean;
  loss: number;
}

function entryVerdict(plan: Plan): EntryVerdict {
  const verdict = planVerdict(plan);
  return {
    isForSale: verdict.readyMade !== null,
    readyMade: verdict.readyMade || 0,
    hasSaving: verdict.saving > 0,
    saving: verdict.saving,
    hasLoss: verdict.loss > 0,
    loss: verdict.loss
  };
}

interface EntryMoves {
  upDisabled: boolean;
  downDisabled: boolean;
  showsMoves: boolean;
}

function entryMoves(moveUp: number | null, moveDown: number | null): EntryMoves {
  return { upDisabled: moveUp === null, downDisabled: moveDown === null, showsMoves: moveUp !== null || moveDown !== null };
}

function charactersKnowingRecipe(recipe: Recipe): string[] {
  const names: string[] = [];
  for (const found of snapshotsInScope()) {
    if (knowsRecipe(found.snapshot, recipe.profession, recipe.id)) {
      names.push(found.character.displayName);
    }
  }
  return names;
}

interface RecipeRequirement {
  key: string;
  profession: string;
  itemId: number;
  knownBy: string;
  source: RecipeSourceView | null;
  learnCost: number | null;
}

export function knownByText(names: string[]): string {
  if (names.length === 0) {
    return "";
  }
  if (names.length === 1) {
    return names[0] + " knows this recipe";
  }
  return names.slice(0, -1).join(", ") + " and " + names[names.length - 1] + " know this recipe";
}

function unknownRecipes(plan: Plan): Recipe[] {
  const recipes: Recipe[] = [];
  for (const node of collectNodes(plan.root, [])) {
    if (node.recipe !== null && recipes.indexOf(node.recipe) === -1 && charactersKnowingRecipe(node.recipe).length === 0) {
      recipes.push(node.recipe);
    }
  }
  return recipes;
}

export function recipesToLearnCost(plans: Plan[]): number {
  const seen: number[] = [];
  let total = 0;
  for (const plan of plans) {
    for (const recipe of unknownRecipes(plan)) {
      if (seen.indexOf(recipe.id) === -1) {
        seen.push(recipe.id);
        total += learnCost(recipe, currentSupply()) || 0;
      }
    }
  }
  return total;
}

interface BindOnPickupRequirement {
  key: string;
  itemId: number;
  text: string;
}

export interface Requirements {
  recipes: RecipeRequirement[];
  bindOnPickup: BindOnPickupRequirement[];
  craftedIsBindOnPickup: boolean;
}

function isUnbuyableBindOnPickup(node: PlanNode, plan: Plan): boolean {
  return isBindOnPickup(node.itemId) && node !== plan.root && node.recipe === null && node.buyOffer === null && node.buyQuantity > 0;
}

export function planRequirements(plan: Plan): Requirements {
  const recipes = new Map<number, PlanNode>();
  const bindOnPickup = new Map<number, number>();
  for (const node of collectNodes(plan.root, [])) {
    if (node.recipe !== null) {
      recipes.set(node.recipe.id, node);
    }
    if (isUnbuyableBindOnPickup(node, plan)) {
      bindOnPickup.set(node.itemId, (bindOnPickup.get(node.itemId) || 0) + node.buyQuantity);
    }
  }
  const recipeRows: RecipeRequirement[] = [];
  for (const node of recipes.values()) {
    const recipe = node.recipe as Recipe;
    const knownBy = charactersKnowingRecipe(recipe);
    let source: RecipeSourceView | null = null;
    let cost: number | null = null;
    if (knownBy.length === 0) {
      source = recipeSource(recipe, true);
      cost = learnCost(recipe, currentSupply());
    }
    recipeRows.push({ key: "recipe-" + recipe.id, profession: recipe.profession + " recipe: ", itemId: node.itemId, knownBy: knownByText(knownBy), source: source, learnCost: cost });
  }
  const bindRows: BindOnPickupRequirement[] = [];
  for (const itemId of bindOnPickup.keys()) {
    bindRows.push({ key: "bind-" + itemId, itemId: itemId, text: " ×" + bindOnPickup.get(itemId) + " bind on pickup: gather or craft it on " + crafterShortName() });
  }
  return { recipes: recipeRows, bindOnPickup: bindRows, craftedIsBindOnPickup: isBindOnPickup(plan.entry.itemId) };
}

function shoppingText(line: ShoppingLine): string {
  return " ×" + line.quantity;
}

interface ShoppingListRow {
  key: number;
  itemId: number;
  quantity: string;
  hasPrice: boolean;
  cost: number;
  where: string;
}

function shoppingListRows(lines: ShoppingLine[]): ShoppingListRow[] {
  return lines.map(function rowOf(line) {
    let where = "";
    if (line.offer !== null) {
      where = " " + line.offer.where;
    }
    return { key: line.itemId, itemId: line.itemId, quantity: shoppingText(line), hasPrice: line.offer !== null, cost: line.cost, where: where };
  });
}

interface TakingListRow {
  key: string;
  itemId: number;
  count: string;
  places: string;
}

function takingListRows(lines: TakingLine[]): TakingListRow[] {
  return lines.map(function rowOf(line) {
    return { key: line.character + "|" + line.itemId, itemId: line.itemId, count: " ×" + line.count, places: takingPlaces(line) };
  });
}

function shoppingExportLines(lines: ShoppingLine[]): ExportLine[] {
  return lines.map(function lineOf(line) {
    return { itemId: line.itemId, quantity: line.quantity, fromVendor: line.offer !== null && line.offer.where === "vendor" };
  });
}

interface Crafter {
  name: string;
  level: number | undefined;
}

function crafterListed(crafters: Crafter[], name: string): boolean {
  for (const crafter of crafters) {
    if (crafter.name === name) {
      return true;
    }
  }
  return false;
}

function knownCrafters(profession: string): Crafter[] {
  const crafters: Crafter[] = [];
  for (const character of inventoryCharactersInScope()) {
    for (const entry of character.professions) {
      if (entry.name === profession) {
        crafters.push({ name: character.name, level: entry.level });
      }
    }
  }
  for (const found of snapshotsInScope()) {
    const entry = professionOf(found.snapshot, profession);
    if (entry !== null && !crafterListed(crafters, found.character.displayName)) {
      crafters.push({ name: found.character.displayName, level: entry.skillPoints });
    }
  }
  return crafters;
}

export interface CrafterRow {
  profession: string;
  names: string;
  classes: string;
}

export function crafterRow(profession: string): CrafterRow {
  const names: string[] = [];
  for (const crafter of knownCrafters(profession)) {
    if (crafter.level) {
      names.push(crafter.name + " (" + crafter.level + ")");
    } else {
      names.push(crafter.name);
    }
  }
  if (names.length === 0) {
    return { profession: profession, names: "none of your characters", classes: "summary-value verdict-bad" };
  }
  return { profession: profession, names: names.join(", "), classes: "summary-value" };
}

export interface InventoryRow {
  key: string;
  name: string;
  label: string;
  money: number;
  included: boolean;
}

function compareNames(first: InventoryCharacter, second: InventoryCharacter): number {
  return first.name.localeCompare(second.name);
}

export function inventoryHint(): string {
  if (state.inventory !== null) {
    return "";
  }
  if (!state.wowFolderConnected) {
    return "Connect your WoW folder to use what your characters have.";
  }
  return "No character has saved their bags yet. Log in with the Upgradinator addon, then /reload in game and press Refresh.";
}

export function inventoryRows(): InventoryRow[] | null {
  if (state.inventory === null) {
    return null;
  }
  const rows: InventoryRow[] = [];
  for (const character of inventoryCharactersInScope().sort(compareNames)) {
    const name = character.name;
    rows.push({ key: name, name: name, label: " " + name + " ", money: character.money, included: crafting.list.excludedCharacters.indexOf(name) === -1 });
  }
  return rows;
}

interface CraftingSummaryView {
  hasLearning: boolean;
  shopping: ShoppingListRow[];
  hasNoShopping: boolean;
  hasShopping: boolean;
  shoppingExport: ExportLine[];
  taking: TakingListRow[];
  hasTaking: boolean;
  crafters: CrafterRow[];
  hasCrafters: boolean;
  useInventory: boolean;
  isLocked: boolean;
  missingInventoryText: string;
  inventoryCharacters: InventoryRow[];
}

export function craftingSummaryView(totals: PlanTotals, learning: number): CraftingSummaryView {
  const shopping = shoppingListRows(totals.shopping);
  const taking = takingListRows(totals.taking);
  const crafters = totals.professions.map(crafterRow);
  return {
    hasLearning: learning > 0,
    shopping: shopping,
    hasNoShopping: shopping.length === 0,
    hasShopping: totals.shopping.length > 0,
    shoppingExport: shoppingExportLines(totals.shopping),
    taking: taking,
    hasTaking: taking.length > 0,
    crafters: crafters,
    hasCrafters: crafters.length > 0,
    useInventory: crafting.list.useInventory,
    isLocked: !crafting.list.useInventory,
    missingInventoryText: inventoryHint(),
    inventoryCharacters: inventoryRows() || []
  };
}

const MIN_SEARCH_LETTERS = 2;
const SUGGESTIONS_LISTED = 30;

export interface SearchSuggestion {
  itemId: number;
  name: string;
  before: string;
  match: string;
  after: string;
  qualityClass: string;
  professions: string;
}

interface FoundItem {
  itemId: number;
  name: string;
  rank: number;
  at: number;
}

function matchRank(lowerName: string, query: string): number {
  if (lowerName.startsWith(query)) {
    return 0;
  }
  if (lowerName.includes(" " + query)) {
    return 1;
  }
  if (lowerName.includes(query)) {
    return 2;
  }
  return -1;
}

function matchPosition(lowerName: string, query: string, rank: number): number {
  if (rank === 1) {
    return lowerName.indexOf(" " + query) + 1;
  }
  return lowerName.indexOf(query);
}

function professionsOf(recipes: Recipe[]): string {
  const names: string[] = [];
  for (const recipe of recipes) {
    if (names.indexOf(recipe.profession) === -1) {
      names.push(recipe.profession);
    }
  }
  return names.join(", ");
}

function compareFound(first: FoundItem, second: FoundItem): number {
  if (first.rank !== second.rank) {
    return first.rank - second.rank;
  }
  return first.name.localeCompare(second.name);
}

export function searchSuggestions(text: string): SearchSuggestion[] {
  const query = text.trim().toLowerCase();
  if (query.length < MIN_SEARCH_LETTERS) {
    return [];
  }
  const found: FoundItem[] = [];
  for (const itemId of recipesByItem().keys()) {
    const name = craftingItem(itemId).name;
    const lowerName = name.toLowerCase();
    const rank = matchRank(lowerName, query);
    if (rank !== -1) {
      found.push({ itemId: itemId, name: name, rank: rank, at: matchPosition(lowerName, query, rank) });
    }
  }
  return found.sort(compareFound).slice(0, SUGGESTIONS_LISTED).map(function suggestionOf(entry) {
    return {
      itemId: entry.itemId,
      name: entry.name,
      before: entry.name.slice(0, entry.at),
      match: entry.name.slice(entry.at, entry.at + query.length),
      after: entry.name.slice(entry.at + query.length),
      qualityClass: qualityClass(craftingItem(entry.itemId).quality),
      professions: professionsOf(recipesByItem().get(entry.itemId) || [])
    };
  });
}

function wholeAmount(text: string): number {
  return Math.max(1, Math.floor(Number(text)) || 1);
}

export function addItem(itemId: number, quantityText: string): void {
  addEntry(itemId, wholeAmount(quantityText));
  setStatus("Added " + craftingItem(itemId).name + ".", "success");
  saveCraftingList();
}

function craftableItemByName(name: string): number | null {
  const wanted = name.trim().toLowerCase();
  for (const itemId of recipesByItem().keys()) {
    if (craftingItem(itemId).name.toLowerCase() === wanted) {
      return itemId;
    }
  }
  return null;
}

function addEntry(itemId: number, quantity: number): void {
  for (const entry of crafting.list.entries) {
    if (entry.itemId === itemId) {
      entry.quantity += quantity;
      return;
    }
  }
  crafting.list.entries.push({ itemId: itemId, quantity: quantity });
}

export function addByName(name: string, quantityText: string): boolean {
  const itemId = craftableItemByName(name);
  if (itemId === null) {
    setStatus("No recipe makes \"" + name + "\". Pick a name from the suggestions.", "error");
    return false;
  }
  addItem(itemId, quantityText);
  return true;
}

export function chooseMode(itemId: number, mode: ChoosableMode): void {
  crafting.list.overrides[itemId] = mode;
  saveCraftingList();
}

export function removeEntry(index: number): void {
  crafting.list.entries.splice(index, 1);
  saveCraftingList();
}

export function changeQuantity(index: number, value: string): void {
  crafting.list.entries[index].quantity = wholeAmount(value);
  saveCraftingList();
}

export function swapEntries(first: number, second: number): void {
  const entries = crafting.list.entries;
  const moved = entries[first];
  entries[first] = entries[second];
  entries[second] = moved;
}

export function shareMaterials(isShared: boolean): void {
  crafting.list.sharesMaterials = isShared;
  saveCraftingList();
}

export function useInventory(isUsed: boolean): void {
  crafting.list.useInventory = isUsed;
  saveCraftingList();
}

export function includeCharacter(name: string, isIncluded: boolean): void {
  const remaining = crafting.list.excludedCharacters.filter(function isOther(excluded) {
    return excluded !== name;
  });
  if (!isIncluded) {
    remaining.push(name);
  }
  crafting.list.excludedCharacters = remaining;
  saveCraftingList();
}

export function loadedItemsText(count: number): string {
  if (count === 1) {
    return "Loaded 1 item from your gear plan.";
  }
  return "Loaded " + count + " items from your gear plan.";
}

export function addFromLocationHash(): void {
  const match = /^#items=([\d:,]+)$/.exec(window.location.hash);
  if (match === null) {
    return;
  }
  const entries: CraftingEntry[] = [];
  for (const part of match[1].split(",")) {
    const pieces = part.split(":");
    const itemId = Number(pieces[0]);
    if (itemId > 0 && canBeHad(itemId)) {
      entries.push({ itemId: itemId, quantity: wholeAmount(pieces[1]) });
    }
  }
  crafting.list.entries = entries;
  history.replaceState(null, "", window.location.pathname);
  setStatus(loadedItemsText(entries.length), "success");
}


export function plannedList(): Plan[] {
  return planList(crafting.list, nameOf(crafterInScope()), currentSupply());
}

interface CraftingRow {
  key: string;
  index: number;
  plan: Plan;
  moveUp: number | null;
  moveDown: number | null;
}

export interface CraftingGroups {
  readyMade: CraftingRow[];
  toCraft: CraftingRow[];
}

function isReadyMadeRow(row: CraftingRow): boolean {
  return isReadyMade(row.plan);
}

function needsCrafting(row: CraftingRow): boolean {
  return !isReadyMade(row.plan);
}

function craftingRowOf(plan: Plan, index: number): CraftingRow {
  return { key: index + ":" + plan.entry.itemId, index: index, plan: plan, moveUp: null, moveDown: null };
}

function withMoves(crafted: CraftingRow[]): CraftingRow[] {
  return crafted.map(function rowWithMoves(row, position) {
    let moveUp: number | null = null;
    let moveDown: number | null = null;
    if (position > 0) {
      moveUp = crafted[position - 1].index;
    }
    if (position < crafted.length - 1) {
      moveDown = crafted[position + 1].index;
    }
    return { key: row.key, index: row.index, plan: row.plan, moveUp: moveUp, moveDown: moveDown };
  });
}

export function craftingGroups(plans: Plan[]): CraftingGroups {
  const rows = plans.map(craftingRowOf);
  return { readyMade: rows.filter(isReadyMadeRow), toCraft: withMoves(rows.filter(needsCrafting)) };
}

interface CrafterLine {
  name: string;
  iconUrl: string;
  nameClass: string;
}

function crafterLine(): CrafterLine | null {
  const crafter = crafterInScope();
  if (crafter === null) {
    return null;
  }
  const classKey = classKeyOf(crafter.displayName);
  return { name: crafter.displayName, iconUrl: classIconUrl(classKey), nameClass: nameClassOf(classKey) };
}

function crafterShortName(): string {
  const crafter = crafterInScope();
  if (crafter === null) {
    return "the crafting character";
  }
  return firstNameOf(crafter.displayName);
}

interface CraftingPageView {
  crafter: CrafterLine | null;
  hasPlans: boolean;
  hasBought: boolean;
  boughtRows: CraftingRow[];
  hasCrafted: boolean;
  craftedRows: CraftingRow[];
  isShared: boolean;
  isLocked: boolean;
  totals: PlanTotals;
  learning: number;
}

export function craftingPageView(): CraftingPageView {
  const plans = plannedList();
  const groups = craftingGroups(plans);
  const together = planListForTotals(crafting.list, plans, nameOf(crafterInScope()), currentSupply());
  return {
    crafter: crafterLine(),
    hasPlans: plans.length > 0,
    hasBought: groups.readyMade.length > 0,
    boughtRows: groups.readyMade,
    hasCrafted: groups.toCraft.length > 0,
    craftedRows: groups.toCraft,
    isShared: crafting.list.sharesMaterials,
    isLocked: !crafting.list.useInventory,
    totals: aggregatePlans(together),
    learning: recipesToLearnCost(together)
  };
}

interface CraftingEntryView {
  quantityId: string;
  quantity: string;
  moves: EntryMoves;
  isCrafted: boolean;
  verdict: EntryVerdict;
  requirements: Requirements;
}

export function craftingEntryView(plan: Plan, index: number, moveUp: number | null, moveDown: number | null): CraftingEntryView {
  return {
    quantityId: "crafting-quantity-" + index,
    quantity: String(plan.entry.quantity),
    moves: entryMoves(moveUp, moveDown),
    isCrafted: plan.root.recipe !== null,
    verdict: entryVerdict(plan),
    requirements: planRequirements(plan)
  };
}

interface PlanTreeChild {
  key: string;
  node: PlanNode;
}

interface PlanTreeNodeView {
  quantity: string;
  choices: MaterialChoice[];
  explanation: string;
  hasChildren: boolean;
  children: PlanTreeChild[];
}

function nodeChoices(node: PlanNode, isMaterial: boolean): MaterialChoice[] {
  if (isMaterial) {
    return materialModeChoices(node);
  }
  return modeChoices(node);
}

export function planTreeNodeView(node: PlanNode, isMaterial: boolean): PlanTreeNodeView {
  return {
    quantity: "×" + node.quantity,
    choices: nodeChoices(node, isMaterial),
    explanation: nodeExplanation(node),
    hasChildren: node.children.length > 0,
    children: node.children.map(function rowOf(child, index) {
      return { key: index + ":" + child.itemId, node: child };
    })
  };
}
