import { reactive, ref } from "vue";
import "../legacy.ts";
import { SKILL_RANKS, patternOf, professionRecipes, recipeById, skillRankAt, stepName } from "../profession-recipes.ts";
import type { CraftCheck, SkillRank } from "../profession-recipes.ts";
import { toolCategoryOfItem } from "../profession-tools.ts";
import { buildGuide } from "../profession-guide.ts";
import { buildGuideCheckingPatterns } from "../profession-patterns.ts";
import type { Guide, GuideOptions } from "../profession-guide.ts";
import { entriesFor, keyedCache } from "../keyed-cache.ts";
import { createStockPool, stockAvailable, supplyInputs } from "../crafting-plan.ts";
import type { CrafterLookup, InventoryCharacter, MaterialSource, Recipe, StockPool, Supply } from "../crafting-plan.ts";
import { boughtKeyOf, planSteps, skippedRecipesOf, toggledPrepTickList } from "../profession-plan.ts";
import { materialWays, remainingNetCost, savesEnough } from "../profession-stages.ts";
import type { MaterialWays } from "../profession-stages.ts";
import { mergedRoutes } from "../profession-material-tree.ts";
import type { StepRoutes } from "../profession-step-materials.ts";
import type { CrafterContext } from "../profession-plan.ts";
import { sourceStatus } from "../folder-data.ts";
import { dropPricesOfAnotherScope } from "./folder-actions.ts";
import { barteringRankOf, classKeyOf, findCharacter, knowsRecipe, professionOf, saveSettings, selectedCharacter, selectedPlayer, snapshotOf, state, workingOvertimeRankOf } from "../state.ts";
import type { Character, PlanPath, PrepTick, SavedGuide } from "../types.ts";
import { classIconUrl, COPPER_PER_SILVER, formatMoney } from "../prices.ts";
import { taskKeysOf } from "./profession-checklist.ts";
import type { CharacterLook } from "./profession-checklist.ts";
import { planSupply } from "./price-scope.ts";
import { canPricePlans } from "./missing-data.ts";
import { otherTabsSaved, planning, planningLabel, saveAfterPlanning } from "./planning.ts";
import { characterOptions, nameClassOf, nameOf } from "./character-choice.ts";
import type { CharacterOption } from "./character-choice.ts";

export { nameOf };

export const PROFESSIONS = ["Alchemy", "Blacksmithing", "Cooking", "Enchanting", "Engineering", "First Aid", "Leatherworking", "Tailoring"];
const MAX_SKILL = 300;
const SECONDARY_PROFESSIONS = ["Cooking", "First Aid", "Fishing"];
const PRIMARY_PROFESSION_LIMIT = 2;

export const guideForm = reactive({ profession: "", from: 1, to: MAX_SKILL, usesCooldowns: false });

export const PLAN_PATHS: PlanPath[] = ["easy", "profit"];

export function openPlanPath(): PlanPath {
  if (state.settings.professionPlanPath === "profit") {
    return "profit";
  }
  return "easy";
}

export function choosePlanPath(path: PlanPath): void {
  state.settings.professionPlanPath = path;
  saveAfterPlanning();
}

export function otherPlanPath(path: PlanPath): PlanPath {
  if (path === "profit") {
    return "easy";
  }
  return "profit";
}

export function countsSalesOn(path: PlanPath): boolean {
  return path === "profit";
}

function pathOfGuide(countsAuctionSales: boolean): PlanPath {
  if (countsAuctionSales) {
    return "profit";
  }
  return "easy";
}

function savedGuidesOf(character: Character, path: PlanPath): Record<string, SavedGuide> | undefined {
  if (path === "profit") {
    return character.profitGuides;
  }
  return character.professionGuides;
}

function writableGuidesOf(character: Character, path: PlanPath): Record<string, SavedGuide> {
  if (path === "profit") {
    if (!character.profitGuides) {
      character.profitGuides = {};
    }
    return character.profitGuides;
  }
  if (!character.professionGuides) {
    character.professionGuides = {};
  }
  return character.professionGuides;
}

export function characterSkill(character: Character | null, profession: string): number | null {
  const entry = professionOf(snapshotOf(character), profession);
  if (entry === null || entry.skillPoints === undefined) {
    return null;
  }
  return entry.skillPoints;
}

function trainedSkillCap(character: Character | null, profession: string): number {
  const entry = professionOf(snapshotOf(character), profession);
  if (entry === null) {
    return 0;
  }
  return entry.maxSkillPoints || 0;
}

function knownRecipeIds(character: Character | null, profession: string): number[] {
  const entry = professionOf(snapshotOf(character), profession);
  if (entry === null) {
    return [];
  }
  return entry.recipeIds || [];
}

function characterProfessions(character: Character | null): string[] {
  const snapshot = snapshotOf(character);
  if (snapshot === null) {
    return [];
  }
  return snapshot.professions.map(function nameOf(entry) {
    return entry.name;
  }).filter(function isSupported(name) {
    return PROFESSIONS.indexOf(name) !== -1;
  });
}

export function savedGuide(character: Character | null, profession: string, path: PlanPath = openPlanPath()): SavedGuide | null {
  if (character === null) {
    return null;
  }
  const guides = savedGuidesOf(character, path);
  if (guides === undefined) {
    return null;
  }
  return guides[profession] || null;
}

export function perksText(character: Character | null): string {
  const perks: string[] = [];
  const workingOvertime = workingOvertimeRankOf(character);
  if (workingOvertime > 0) {
    perks.push("Working Overtime " + workingOvertime);
  }
  const bartering = barteringRankOf(character);
  if (bartering > 0) {
    perks.push("Bartering " + bartering);
  }
  return perks.join(" · ");
}

function trainedRankEnd(character: Character | null, profession: string): number {
  const cap = trainedSkillCap(character, profession);
  return SKILL_RANKS.reduce(function highestTrained(end, rank) {
    if (rank.to <= cap) {
      return rank.to;
    }
    return end;
  }, 0);
}

function targetSkill(character: Character | null, profession: string, from: number): number {
  const saved = savedGuide(character, profession);
  if (saved !== null && saved.guide.to > from) {
    return saved.guide.to;
  }
  return Math.max(skillRankAt(from).to, trainedRankEnd(character, profession));
}

function startingSkill(character: Character | null, profession: string): number {
  return Math.max(1, characterSkill(character, profession) || 1);
}

export function chooseProfession(profession: string): void {
  guideForm.profession = profession;
  guideForm.from = startingSkill(selectedCharacter(), profession);
  guideForm.to = targetSkill(selectedCharacter(), profession, guideForm.from);
}

export function boughtKey(rank: SkillRank, itemId: number): string {
  return boughtKeyOf(rank.name, itemId);
}

export function chooseCharacter(slug: string): void {
  state.settings.selectedCharacterSlug = slug;
  saveAfterPlanning();
  dropPricesOfAnotherScope();
  chooseProfession(professionChoices(selectedCharacter())[0].name);
  keepMaterialRoutes();
}

export function startGuidePage(): void {
  chooseProfession(professionChoices(selectedCharacter())[0].name);
}

function isOffered(profession: string): boolean {
  return professionChoices(selectedCharacter()).some(function hasName(choice) {
    return choice.name === profession;
  });
}

export function refreshGuideForm(): void {
  const character = selectedCharacter();
  if (!isOffered(guideForm.profession)) {
    chooseProfession(professionChoices(character)[0].name);
    return;
  }
  guideForm.from = startingSkill(character, guideForm.profession);
  if (guideForm.to <= guideForm.from) {
    guideForm.to = targetSkill(character, guideForm.profession, guideForm.from);
  }
}

function ownedToolCategories(pool: StockPool): number[] {
  const categories: number[] = [];
  for (const itemId of pool.keys()) {
    const categoryId = toolCategoryOfItem(itemId);
    if (categoryId !== undefined && categories.indexOf(categoryId) === -1) {
      categories.push(categoryId);
    }
  }
  return categories;
}

interface GuideRequest {
  profession: string;
  from: number;
  to: number;
  usesCooldowns: boolean;
  countsAuctionSales: boolean;
  workingOvertimeRank: number;
  skippedRecipeIds: number[];
}

function heldStock(pool: StockPool): Map<number, number> {
  const held = new Map<number, number>();
  for (const itemId of pool.keys()) {
    held.set(itemId, stockAvailable(pool, itemId));
  }
  return held;
}

function addPatternsOf(held: Map<number, number>, everyone: StockPool, profession: string): void {
  for (const recipe of professionRecipes(profession)) {
    const pattern = patternOf(recipe);
    if (pattern !== null && everyone.has(pattern)) {
      held.set(pattern, stockAvailable(everyone, pattern));
    }
  }
}

function guideOptions(character: Character, request: GuideRequest, ignored: string[], smallMailAlts: string[], supply: Supply): GuideOptions {
  const pool = createStockPool(nameOf(character), ignored.concat(smallMailAlts), supply);
  const held = heldStock(pool);
  if (smallMailAlts.length > 0) {
    addPatternsOf(held, createStockPool(nameOf(character), ignored, supply), request.profession);
  }
  return { knownRecipeIds: knownRecipeIds(character, request.profession), canCraft: canCraftFor(character, request.profession), ownedTools: ownedToolCategories(pool), countsAuctionSales: request.countsAuctionSales, workingOvertimeRank: request.workingOvertimeRank, skippedRecipeIds: request.skippedRecipeIds, held: held, trainedTo: trainedSkillCap(character, request.profession) };
}

type GuideBuilder = typeof buildGuide;
type MaterialChoices = NonNullable<SavedGuide["materialChoices"]>;

function altsLeftOut(character: Character, guide: Guide, ignored: string[], choices: MaterialChoices, supply: Supply): string[] {
  const saved: SavedGuide = { createdAt: 0, guide: guide, doneSteps: [], boughtMaterials: [], materialChoices: choices, ignoredCharacters: ignored };
  const profession = guide.profession;
  return planSteps(saved, crafterContext(character, profession, characterSkill(character, profession), ignored), supply).leftOut;
}

export function guideWithoutSmallMails(character: Character, request: GuideRequest, previous: SavedGuide | null, supply: Supply, build: GuideBuilder): Guide {
  const ignored = ignoredCharactersOf(previous);
  function builtWithout(alts: string[], builder: GuideBuilder): Guide {
    return builder(request.profession, request.from, request.to, guideOptions(character, request, ignored, alts, supply), supply);
  }
  function leftOutOf(guide: Guide): string[] {
    return altsLeftOut(character, guide, ignored, materialChoicesOf(previous), supply);
  }
  const plain = builtWithout([], buildGuide);
  const leftOut = leftOutOf(plain);
  if (leftOut.length === 0 && build === buildGuide) {
    return plain;
  }
  const guide = builtWithout(leftOut, build);
  const others = leftOutOf(guide).filter(function isStillCounted(name) {
    return !leftOut.includes(name);
  });
  if (others.length === 0) {
    return guide;
  }
  return builtWithout(leftOut.concat(others), build);
}

function materialChoicesOf(saved: SavedGuide | null): MaterialChoices {
  if (saved !== null && saved.materialChoices) {
    return saved.materialChoices;
  }
  return {};
}

function previousGuide(character: Character, profession: string, path: PlanPath): SavedGuide | null {
  return savedGuide(character, profession, path) || savedGuide(character, profession, otherPlanPath(path));
}

type ReplacedKind = "made" | "removed";

interface ReplacedPlan {
  slug: string;
  profession: string;
  kind: ReplacedKind;
  before: Partial<Record<PlanPath, SavedGuide>>;
}

const replacedPlan = ref<ReplacedPlan | null>(null);

function savePlanChange(): void {
  replacedPlan.value = null;
  saveAfterPlanning();
}

interface PlanBefore {
  path: PlanPath;
  previous: SavedGuide | null;
  earlier: ReplacedPlan | null;
}

async function saveNewGuide(character: Character, request: GuideRequest): Promise<PlanBefore | null> {
  const path = pathOfGuide(request.countsAuctionSales);
  const previous = previousGuide(character, request.profession, path);
  const supply = planSupply(request);
  const guide = guideWithoutSmallMails(character, request, previous, supply, buildGuideCheckingPatterns);
  const saved: SavedGuide = { createdAt: Date.now(), guide: guide, doneSteps: [], boughtMaterials: [], materialChoices: materialChoicesOf(previous), ignoredCharacters: ignoredCharactersOf(previous) };
  Object.assign(saved, waysOf(character, saved, supply));
  await otherTabsSaved();
  const owner = findCharacter(character.slug);
  if (owner === null) {
    return null;
  }
  const latest = previousGuide(owner, request.profession, path);
  saved.materialChoices = materialChoicesOf(latest);
  saved.ignoredCharacters = ignoredCharactersOf(latest);
  const before: PlanBefore = { path: path, previous: savedGuide(owner, request.profession, path), earlier: replacedPlan.value };
  writableGuidesOf(owner, path)[request.profession] = saved;
  replacedPlan.value = null;
  saveSettings();
  return before;
}

function waysOf(character: Character, saved: SavedGuide, supply: Supply): MaterialWays {
  const profession = saved.guide.profession;
  return materialWays(saved, crafterContext(character, profession, characterSkill(character, profession), ignoredCharactersOf(saved)), supply);
}

export function keepMaterialRoutes(): void {
  if (sourceStatus("tsm") !== "found") {
    return;
  }
  const character = selectedCharacter();
  if (character === null) {
    return;
  }
  let kept = false;
  for (const path of PLAN_PATHS) {
    for (const saved of Object.values(savedGuidesOf(character, path) || {})) {
      if (saved.stepRoutes === undefined || saved.boughtReadyMade === undefined) {
        const ways = waysOf(character, saved, planSupply(saved.guide));
        saved.stepRoutes = saved.stepRoutes || ways.stepRoutes;
        saved.boughtReadyMade = ways.boughtReadyMade;
        kept = true;
      }
    }
  }
  if (kept) {
    saveAfterPlanning();
  }
}

export function switchRoutes(saved: SavedGuide, choices: StepRoutes): void {
  saved.stepRoutes = mergedRoutes([saved.stepRoutes || {}, choices]);
  savePlanChange();
}

function isSamePlanChange(replaced: ReplacedPlan | null, character: Character, profession: string, kind: ReplacedKind): replaced is ReplacedPlan {
  return replaced !== null && replaced.slug === character.slug && replaced.profession === profession && replaced.kind === kind;
}

function noteReplaced(character: Character, profession: string, kind: ReplacedKind, path: PlanPath, previous: SavedGuide | null, earlier: ReplacedPlan | null): void {
  const before: Partial<Record<PlanPath, SavedGuide>> = {};
  if (isSamePlanChange(earlier, character, profession, kind)) {
    Object.assign(before, earlier.before);
  }
  if (previous !== null) {
    before[path] = previous;
  }
  if (Object.keys(before).length === 0) {
    replacedPlan.value = null;
    return;
  }
  replacedPlan.value = { slug: character.slug, profession: profession, kind: kind, before: before };
}

export interface AskedPlan {
  slug: string | null;
  profession: string;
  from: number;
  to: number;
  usesCooldowns: boolean;
}

export function planAsked(): AskedPlan {
  guideForm.from = Math.max(1, Math.min(MAX_SKILL - 1, Math.floor(guideForm.from)));
  guideForm.to = Math.max(guideForm.from + 1, Math.min(MAX_SKILL, Math.floor(guideForm.to)));
  return { slug: state.settings.selectedCharacterSlug, profession: guideForm.profession, from: guideForm.from, to: guideForm.to, usesCooldowns: guideForm.usesCooldowns };
}

export async function makeGuide(asked: AskedPlan, path: PlanPath, alongside?: boolean): Promise<void> {
  const character = selectedCharacter();
  if (character === null || character.slug !== asked.slug) {
    return;
  }
  const skipped = skippedRecipesOf(savedGuide(character, asked.profession, path));
  const before = await saveNewGuide(character, { profession: asked.profession, from: asked.from, to: asked.to, usesCooldowns: asked.usesCooldowns, countsAuctionSales: countsSalesOn(path), workingOvertimeRank: workingOvertimeRankOf(character), skippedRecipeIds: skipped });
  if (before === null) {
    return;
  }
  let earlier: ReplacedPlan | null = null;
  if (alongside === true) {
    earlier = before.earlier;
  }
  noteReplaced(character, asked.profession, "made", before.path, before.previous, earlier);
}

function ownerOf(saved: SavedGuide): Character | null {
  const character = selectedCharacter();
  function isSavedOn(path: PlanPath): boolean {
    return savedGuide(character, saved.guide.profession, path)?.createdAt === saved.createdAt;
  }
  if (PLAN_PATHS.some(isSavedOn)) {
    return character;
  }
  return null;
}

async function remakeWithSkipped(saved: SavedGuide, skippedRecipeIds: number[]): Promise<void> {
  const character = ownerOf(saved);
  if (character === null) {
    return;
  }
  const from = planStartAt(saved, characterSkill(character, saved.guide.profession) || 0) ?? saved.guide.from;
  await saveNewGuide(character, requestFromSkill(saved, character, from, skippedRecipeIds));
}

export interface NewPlanHint {
  from: number;
  text: string;
}

const newPlanHints = keyedCache<NewPlanHint | null>();

function requestFromSkill(saved: SavedGuide, character: Character, from: number, skippedRecipeIds: number[]): GuideRequest {
  const guide = saved.guide;
  return { profession: guide.profession, from: from, to: guide.to, usesCooldowns: Boolean(guide.usesCooldowns), countsAuctionSales: Boolean(guide.countsAuctionSales), workingOvertimeRank: workingOvertimeRankOf(character), skippedRecipeIds: skippedRecipeIds };
}

function planStartAt(saved: SavedGuide, skill: number): number | null {
  const from = Math.max(saved.guide.from, skill);
  if (from >= saved.guide.to) {
    return null;
  }
  return from;
}

function comparedNewPlan(saved: SavedGuide, character: Character, skill: number, supply: Supply): NewPlanHint | null {
  const from = planStartAt(saved, skill);
  if (from === null) {
    return null;
  }
  const ignored = ignoredCharactersOf(saved);
  const context = crafterContext(character, saved.guide.profession, skill, ignored);
  const fresh = guideWithoutSmallMails(character, requestFromSkill(saved, character, from, skippedRecipesOf(saved)), saved, supply, buildGuide);
  const current = remainingNetCost(saved, context, supply, from);
  const renewed = remainingNetCost(Object.assign({}, saved, { guide: fresh }), context, supply, from);
  const saving = current - renewed;
  if (!savesEnough(saving, current)) {
    return null;
  }
  return { from: from, text: "A new plan from " + from + " would cost about " + formatMoney(Math.round(saving / COPPER_PER_SILVER) * COPPER_PER_SILVER) + " less with today's prices, counting the money back." };
}

function crafterInputs(): unknown[] {
  const inputs: unknown[] = [];
  for (const other of state.settings.characters) {
    inputs.push(other.slug, other.displayName, snapshotOf(other));
  }
  return inputs;
}

export function newPlanHint(saved: SavedGuide | null, character: Character | null, skill: number | null): NewPlanHint | null {
  if (saved === null || character === null || skill === null || !canPricePlans()) {
    return null;
  }
  const planInputs: unknown[] = [saved, saved.guide, snapshotOf(character), skill, ignoredCharactersOf(saved).join("|"), JSON.stringify(saved.materialChoices || {})];
  const supply = planSupply(saved.guide);
  const entries = entriesFor(newPlanHints, planInputs.concat(crafterInputs(), supplyInputs(supply)));
  if (!entries.has(0)) {
    entries.set(0, comparedNewPlan(saved, character, skill, supply));
  }
  return entries.get(0) || null;
}

export async function remakeFromSkill(saved: SavedGuide, from: number): Promise<void> {
  const character = ownerOf(saved);
  if (character === null) {
    return;
  }
  const before = await saveNewGuide(character, requestFromSkill(saved, character, from, skippedRecipesOf(saved)));
  if (before !== null) {
    noteReplaced(character, saved.guide.profession, "made", before.path, before.previous, null);
  }
}

function isReplacedHere(replaced: ReplacedPlan | null, character: Character | null, kind: ReplacedKind): replaced is ReplacedPlan {
  return replaced !== null && character !== null && isSamePlanChange(replaced, character, guideForm.profession, kind) && replaced.before[openPlanPath()] !== undefined;
}

export function canUndoNewPlan(character: Character | null): boolean {
  return isReplacedHere(replacedPlan.value, character, "made");
}

export function removedPlanNotice(character: Character | null): string {
  if (!isReplacedHere(replacedPlan.value, character, "removed")) {
    return "";
  }
  return guideForm.profession + " plan removed.";
}

export function undoNewPlan(): void {
  const character = selectedCharacter();
  const replaced = replacedPlan.value;
  if (character === null || replaced === null || !isReplacedHere(replaced, character, replaced.kind)) {
    return;
  }
  for (const path of PLAN_PATHS) {
    const saved = replaced.before[path];
    if (saved !== undefined) {
      writableGuidesOf(character, path)[replaced.profession] = saved;
    }
  }
  savePlanChange();
}

export function skipRecipe(saved: SavedGuide, recipeId: number): Promise<void> {
  return remakeWithSkipped(saved, skippedRecipesOf(saved).concat([recipeId]));
}

export function unskipRecipe(saved: SavedGuide, recipeId: number): Promise<void> {
  return remakeWithSkipped(saved, skippedRecipesOf(saved).filter(function isOther(skippedId) {
    return skippedId !== recipeId;
  }));
}

export interface SkippedRecipeRow {
  recipeId: number;
  name: string;
  separator: string;
}

function listSeparator(position: number): string {
  if (position === 0) {
    return "";
  }
  return " · ";
}

export function skippedRecipeRows(saved: SavedGuide): SkippedRecipeRow[] {
  return skippedRecipesOf(saved).map(function rowOf(recipeId, position) {
    const recipe = recipeById(saved.guide.profession, recipeId);
    let itemId: number | null = null;
    let kind = "";
    if (recipe !== null) {
      itemId = recipe.itemId;
      if (patternOf(recipe) !== null && !knowsRecipe(snapshotOf(selectedCharacter()), saved.guide.profession, recipeId)) {
        kind = "Pattern: ";
      }
    }
    return { recipeId: recipeId, name: kind + stepName(recipeId, itemId), separator: listSeparator(position) };
  });
}

export function discardGuide(profession: string, path: PlanPath): void {
  const character = selectedCharacter();
  if (character === null) {
    return;
  }
  const previous = savedGuide(character, profession, path);
  delete writableGuidesOf(character, path)[profession];
  savePlanChange();
  noteReplaced(character, profession, "removed", path, previous, null);
}

function toggled<Value>(list: Value[], value: Value): Value[] {
  if (list.indexOf(value) === -1) {
    return list.concat([value]);
  }
  return list.filter(function isOther(entry) {
    return entry !== value;
  });
}

interface TimedTicks<Key> {
  ticked: Key[];
  at: Record<string, number>;
}

function changedTicks<Key extends string | number>(ticked: Key[], at: Record<string, number> | undefined, keys: Key[], done: boolean): TimedTicks<Key> {
  const times = Object.assign({}, at);
  const others = ticked.filter(function isOther(key) {
    return keys.indexOf(key) === -1;
  });
  for (const key of keys) {
    delete times[String(key)];
  }
  if (!done) {
    return { ticked: others, at: times };
  }
  for (const key of keys) {
    times[String(key)] = Date.now();
  }
  return { ticked: others.concat(keys), at: times };
}

export function toggleSteps(saved: SavedGuide, indexes: number[]): void {
  const allTicked = indexes.every(function isTicked(index) {
    return saved.doneSteps.indexOf(index) !== -1;
  });
  const steps = changedTicks(saved.doneSteps, saved.doneStepsAt, indexes, !allTicked);
  saved.doneSteps = steps.ticked;
  saved.doneStepsAt = steps.at;
  savePlanChange();
}

export function setBoughtTicks(saved: SavedGuide, keys: string[], bought: boolean): void {
  const buys = changedTicks(saved.boughtMaterials, saved.boughtAt, keys, bought);
  saved.boughtMaterials = buys.ticked;
  saved.boughtAt = buys.at;
  savePlanChange();
}

export function toggleBought(saved: SavedGuide, key: string, bought: boolean): void {
  setBoughtTicks(saved, [key], !bought);
}

export interface ProfessionChoice {
  name: string;
  label: string;
}

export function isSecondary(name: string): boolean {
  return SECONDARY_PROFESSIONS.indexOf(name) !== -1;
}

function primaryCount(character: Character | null): number {
  const snapshot = snapshotOf(character);
  if (snapshot === null) {
    return 0;
  }
  return snapshot.professions.filter(function isPrimary(entry) {
    return !isSecondary(entry.name);
  }).length;
}

function plainChoice(name: string): ProfessionChoice {
  return { name: name, label: name };
}

export function professionChoices(character: Character | null): ProfessionChoice[] {
  const own = characterProfessions(character);
  const others = PROFESSIONS.filter(function isNotOwn(name) {
    return own.indexOf(name) === -1;
  });
  if (primaryCount(character) >= PRIMARY_PROFESSION_LIMIT) {
    return own.concat(others.filter(isSecondary)).map(plainChoice);
  }
  return own.map(function ownOption(name) {
    return { name: name, label: name + " (yours)" };
  }).concat(others.map(plainChoice));
}

export function madeLine(made: string, skill: number | null): string {
  if (skill === null) {
    return made;
  }
  return made + " · your skill " + skill;
}

export function chooseMaterialSource(itemId: number, source: MaterialSource): void {
  const saved = savedGuide(selectedCharacter(), guideForm.profession);
  if (saved === null) {
    return;
  }
  if (!saved.materialChoices) {
    saved.materialChoices = {};
  }
  saved.materialChoices[itemId] = source;
  savePlanChange();
}

export function togglePreps(saved: SavedGuide, ticks: PrepTick[]): void {
  const at = Date.now();
  saved.donePrep = toggledPrepTickList(saved.donePrep || [], ticks.map(function stamped(tick) { return Object.assign({}, tick, { at: at }); }));
  savePlanChange();
}

export function ignoredCharactersOf(saved: SavedGuide | null): string[] {
  if (saved === null) {
    return [];
  }
  return saved.ignoredCharacters || [];
}

export function toggleIgnoredCharacter(saved: SavedGuide, name: string): void {
  saved.ignoredCharacters = toggled(ignoredCharactersOf(saved), name);
  savePlanChange();
}

function craftsItself(character: Character | null, profession: string, recipe: Recipe): boolean {
  return recipe.profession === profession || knowsRecipe(snapshotOf(character), recipe.profession, recipe.id);
}

function otherCrafter(character: Character | null, recipe: Recipe): Character | null {
  const snapshot = snapshotOf(character);
  if (character === null || snapshot === null) {
    return null;
  }
  for (const other of state.settings.characters) {
    const otherSnapshot = snapshotOf(other);
    if (other.slug !== character.slug && otherSnapshot !== null && otherSnapshot.ruleset === snapshot.ruleset && otherSnapshot.faction === snapshot.faction && knowsRecipe(otherSnapshot, recipe.profession, recipe.id)) {
      return other;
    }
  }
  return null;
}

function crafterElsewhere(character: Character | null, profession: string, recipe: Recipe): Character | null {
  if (craftsItself(character, profession, recipe)) {
    return null;
  }
  return otherCrafter(character, recipe);
}

function isKnownBy(name: string, recipe: Recipe): boolean {
  return state.settings.characters.some(function isTheirs(character) {
    return character.displayName === name && knowsRecipe(snapshotOf(character), recipe.profession, recipe.id);
  });
}

function craftersFor(character: Character | null, profession: string): CrafterLookup {
  return function crafterOf(recipe: Recipe, consumer: string | null): string | null {
    if (consumer !== null && isKnownBy(consumer, recipe)) {
      return consumer;
    }
    const crafter = crafterElsewhere(character, profession, recipe);
    if (crafter === null) {
      return null;
    }
    return crafter.displayName;
  };
}

function canCraftFor(character: Character | null, profession: string): CraftCheck {
  return function canCraft(recipe: Recipe): boolean {
    return craftsItself(character, profession, recipe) || otherCrafter(character, recipe) !== null;
  };
}

function savedCharacter(name: string): InventoryCharacter | null {
  if (state.inventory === null) {
    return null;
  }
  return state.inventory.characters[name] || null;
}

export function saveWrittenAt(name: string): number {
  const own = savedCharacter(name);
  if (own === null) {
    return 0;
  }
  return own.writtenAt;
}

export function boughtSeenAt(name: string, byMail: boolean): number {
  const own = savedCharacter(name);
  if (own === null) {
    return 0;
  }
  if (!byMail) {
    return own.writtenAt;
  }
  return Math.min(own.writtenAt, own.mailReadAt);
}

export function crafterContext(character: Character | null, profession: string, skill: number | null, ignored: string[]): CrafterContext {
  return { name: nameOf(character), skill: skill, trainedTo: trainedSkillCap(character, profession), knownRecipeIds: knownRecipeIds(character, profession), canCraft: canCraftFor(character, profession), crafterElsewhere: craftersFor(character, profession), ignoredCharacters: ignored, inventoryAt: saveWrittenAt(nameOf(character)), mailboxAt: boughtSeenAt(nameOf(character), true) };
}

export function characterLook(name: string): CharacterLook {
  const classKey = classKeyOf(name);
  return { icon: classIconUrl(classKey), nameClass: nameClassOf(classKey) };
}

export function toggleTask(saved: SavedGuide, key: string, done: boolean): void {
  const tasks = changedTicks(saved.doneTasks || [], saved.doneTasksAt, taskKeysOf(key), !done);
  saved.doneTasks = tasks.ticked;
  saved.doneTasksAt = tasks.at;
  savePlanChange();
}

function makePlansLabel(saved: SavedGuide | null, otherSaved: SavedGuide | null): string {
  if (saved !== null || otherSaved !== null) {
    return planningLabel("form", "Make new plans");
  }
  return planningLabel("form", "Make a plan");
}

function perksLine(character: Character | null): string {
  const perks = perksText(character);
  if (perks === "") {
    return "";
  }
  return " · " + perks;
}

interface ProfessionFormView {
  characters: CharacterOption[];
  selectedSlug: string;
  professions: ProfessionChoice[];
  maxFrom: number;
  maxTo: number;
  hasNoPrices: boolean;
  makeLabel: string;
  makeDisabled: boolean;
  perksLine: string;
}

export function professionFormView(): ProfessionFormView {
  const character = selectedCharacter();
  const path = openPlanPath();
  const hasNoPrices = !canPricePlans();
  return {
    characters: characterOptions(),
    selectedSlug: state.settings.selectedCharacterSlug || "",
    professions: professionChoices(character),
    maxFrom: MAX_SKILL - 1,
    maxTo: MAX_SKILL,
    hasNoPrices: hasNoPrices,
    makeLabel: makePlansLabel(savedGuide(character, guideForm.profession, path), savedGuide(character, guideForm.profession, otherPlanPath(path))),
    makeDisabled: hasNoPrices || planning.busy || selectedPlayer() === null || guideForm.from >= MAX_SKILL,
    perksLine: perksLine(character)
  };
}
