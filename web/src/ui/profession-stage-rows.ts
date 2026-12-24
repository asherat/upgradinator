import { isBoughtTick } from "../profession-plan.ts";
import { needsRankTraining, rankBookOf, recipeById, stepName } from "../profession-recipes.ts";
import type { SkillRank } from "../profession-recipes.ts";
import { toolCategory } from "../profession-tools.ts";
import type { Guide, GuideLesson } from "../profession-guide.ts";
import { craftingItem, supplyInputs } from "../crafting-plan.ts";
import { entriesFor, keyedCache } from "../keyed-cache.ts";
import type { MaterialSource, ShoppingLine, Supply, TakingLine } from "../crafting-plan.ts";
import { openNetCost, planStages, recipesStillCrafted, routeSwitch, savesEnough } from "../profession-stages.ts";
import type { PlannedLesson, PlannedStage, RouteSwitch } from "../profession-stages.ts";
import { summedAltCrafts, summedTaking } from "../profession-tallies.ts";
import type { AltCraft } from "../profession-tallies.ts";
import type { CrafterContext, PlannedStep } from "../profession-plan.ts";
import { formatMoney, moneyWhenShort } from "../prices.ts";
import { cheaperRoutes, mergedRoutes, routeCount } from "../profession-material-tree.ts";
import type { CheaperRoutes } from "../profession-material-tree.ts";
import type { StepRoutes } from "../profession-step-materials.ts";
import { placesText } from "./inventory-text.ts";
import { selectedCharacter, snapshotOf, state } from "../state.ts";
import type { Character, PlanPath, SavedGuide } from "../types.ts";
import { heldBookSource, recipeSource, trainerSource } from "./recipe-sources.ts";
import { shortDateTime } from "../dates.ts";
import type { RecipeSourceView } from "./recipe-sources.ts";
import type { ExportLine } from "./shopping-export.ts";
import { TRAINING_REQUIREMENT, altPartsByStage, checklistDone, checklistGroups, crafterTitle, craftsNote, foldHeadTag, foldWrapperTag, isAuctionRow, isBoughtByCharacter, isOwnTally, isVendorRow, requirementRows, stageMaterials, unboughtPatterns, unpaidPostage } from "./profession-checklist.ts";
import type { AltPart, CharacterLook, ChecklistGroup, ChecklistLine, LessonRow, MaterialRow, RequirementRow, SkipNote, StageAlts } from "./profession-checklist.ts";
import { PLAN_PATHS, boughtKey, boughtSeenAt, canUndoNewPlan, characterLook, characterSkill, crafterContext, crafterInputs, guideForm, ignoredCharactersOf, madeLine, nameOf, newPlanHint, openPlanPath, otherPlanPath, removedPlanNotice, savedGuide, setBoughtTicks, skippedRecipeRows } from "./profession-page.ts";
import type { NewPlanHint, SkippedRecipeRow } from "./profession-page.ts";
import { comparison, comparisonNote, comparisonRows } from "./profession-comparison.ts";
import type { ComparisonRow } from "./profession-comparison.ts";
import { planning, planningLabel } from "./planning.ts";
import type { FirstCraftRow, LearnRow, StepRow } from "./profession-step-rows.ts";
import { attachLearnRows, learnRows, lessonItemId, mergeNoSkillFirstCrafts, stepRow } from "./profession-step-rows.ts";
import { planSupply } from "./price-scope.ts";

function stageTools(profession: string, steps: PlannedStep[]): { name: string; owned: boolean }[] {
  const needed: number[] = [];
  const obtained: number[] = [];
  for (const planned of steps) {
    const recipe = recipeById(profession, planned.step.recipeId);
    for (const categoryId of (recipe && recipe.tools) || []) {
      if (needed.indexOf(categoryId) === -1) {
        needed.push(categoryId);
      }
    }
    obtained.push(...(planned.step.tools || []));
  }
  return needed.map(function toolOf(categoryId) {
    return { name: toolCategory(categoryId).name, owned: obtained.indexOf(categoryId) === -1 };
  });
}

export function skipNote(guide: Guide, recipeId: number): SkipNote | null {
  const found = (guide.skipCosts || []).find(function isRecipe(skipCost) {
    return skipCost.recipeId === recipeId;
  });
  if (found === undefined) {
    return null;
  }
  if (found.stuckAt !== null) {
    return { text: "the plan stops at " + found.stuckAt + " without it", copper: null, after: "" };
  }
  if (found.spendsMore !== undefined) {
    return { text: "the plan spends ", copper: found.spendsMore, after: " more" };
  }
  if (found.extra > 0) {
    return { text: "the plan costs ", copper: found.extra, after: " more" };
  }
  if (found.extra < 0) {
    return { text: "saves ", copper: -found.extra, after: "" };
  }
  return { text: "the plan costs the same", copper: null, after: "" };
}

type PatternLesson = PlannedLesson & { teachingItemId: number };

function shownLessonItemId(lesson: PatternLesson): number {
  const made = lessonItemId(lesson);
  if (made === null) {
    return lesson.teachingItemId;
  }
  return made;
}

function lessonRow(guide: Guide, lesson: PatternLesson): LessonRow {
  const recipe = recipeById(guide.profession, lesson.recipeId);
  let source: RecipeSourceView = { text: "", lines: [] };
  if (recipe !== null && lesson.heldBy === null) {
    source = recipeSource(recipe, false);
  }
  return { key: lesson.recipeId, itemId: shownLessonItemId(lesson), patternItemId: lesson.teachingItemId, name: stepName(lesson.recipeId, lesson.itemId), where: "from skill " + lesson.learnAt, cost: lesson.cost, hasCost: lesson.cost > 0, source: source, skipNote: skipNote(guide, lesson.recipeId), fromVendor: lesson.fromVendor, heldBy: lesson.heldBy };
}

function buyerSuffix(buyer: string): string {
  if (buyer === "") {
    return "";
  }
  return ":" + buyer;
}

function materialRow(saved: SavedGuide, planned: PlannedStage, line: ShoppingLine, crafterName: string): MaterialRow {
  const rank = planned.rank;
  const key = boughtKey(rank, line.itemId) + buyerSuffix(line.buyer);
  const fromVendor = line.offer !== null && line.offer.where === "vendor";
  return { key: key, itemId: line.itemId, inputId: "material-" + rank.name + "-" + line.itemId + buyerSuffix(line.buyer).replace(/\W/g, "-"), count: line.quantity, quantity: line.quantity + "×", cost: line.cost, hasPrice: line.offer !== null, fromVendor: fromVendor, bought: isBoughtTick(saved, key, boughtSeenAt(line.buyer || crafterName, !fromVendor)), moreLater: planned.boughtLater.indexOf(line.itemId) !== -1, buyer: line.buyer };
}

export interface BuyGroup<Row> {
  key: string;
  label: string;
  rows: Row[];
}

function hasRows(group: BuyGroup<unknown>): boolean {
  return group.rows.length > 0;
}

export function buyGroups<Row extends { fromVendor: boolean }>(rows: Row[]): BuyGroup<Row>[] {
  return [
    { key: "auction", label: "On the auction house", rows: rows.filter(isAuctionRow) },
    { key: "vendor", label: "From a vendor", rows: rows.filter(isVendorRow) }
  ].filter(hasRows);
}

export interface TakingRow {
  key: string;
  itemId: number;
  character: string;
  recipient: string;
  count: number;
  placeCounts: Record<string, number>;
  quantity: string;
  places: string;
  note: string;
}

function recipientText(recipient: string): string {
  if (recipient === "") {
    return "";
  }
  return ", to " + recipient;
}

function takingRow(line: TakingLine): TakingRow {
  return { key: line.character + "|" + line.itemId + "|" + line.recipient, itemId: line.itemId, character: line.character, recipient: line.recipient, count: line.count, placeCounts: line.places, quantity: line.count + "×", places: placesText(line.places) + recipientText(line.recipient), note: "" };
}

function stageTaking(stage: StageRow): TakingLine[] {
  return stage.taking;
}

function summedTakingRows(stages: StageRow[]): TakingRow[] {
  return summedTaking(stages.map(stageTaking)).map(takingRow);
}

function compareByCost(first: MaterialRow, second: MaterialRow): number {
  return second.cost - first.cost;
}

function addUnboughtCost(total: number, row: MaterialRow): number {
  if (row.bought) {
    return total;
  }
  return total + row.cost;
}

function isBoughtRow(row: MaterialRow): boolean {
  return row.bought;
}

function isNotBoughtRow(row: MaterialRow): boolean {
  return !row.bought;
}

function exportLine(row: MaterialRow): ExportLine {
  return { itemId: row.itemId, quantity: row.count, fromVendor: row.fromVendor };
}

export interface StageRow {
  key: string;
  title: string;
  training: string;
  cost: number;
  moneyBack: number;
  salesBack: number;
  runningTotal: number;
  steps: StepRow[];
  requirements: RequirementRow[];
  hasRequirements: boolean;
  groups: ChecklistGroup[];
  craftNumber: number;
  craftLook: CharacterLook;
  craftName: string;
  progress: string;
  finished: boolean;
  materials: MaterialRow[];
  hasMaterials: boolean;
  taking: TakingLine[];
  altCrafts: AltCraft[];
  allBought: boolean;
  tickAllLabel: string;
  stillToBuy: number;
  exportName: string;
  toBuy: ExportLine[];
  hasToBuy: boolean;
  cheaperRoutes: CheaperRoutes;
  openNet: number;
}

export interface RouteSaving {
  text: string;
  choices: StepRoutes;
}

function materialsText(count: number): string {
  if (count === 1) {
    return "1 material";
  }
  return count + " materials";
}

function switchedItemCount(choices: StepRoutes): number {
  const itemIds = new Set<string>();
  for (const route of Object.values(choices)) {
    for (const itemId of Object.keys(route)) {
      itemIds.add(itemId);
    }
  }
  return itemIds.size;
}

function sourcesOf(route: Record<string, MaterialSource>): MaterialSource[] {
  return Object.values(route);
}

function switchVerb(choices: StepRoutes): string {
  const sources = Object.values(choices).flatMap(sourcesOf);
  const count = materialsText(switchedItemCount(choices));
  if (sources.every(function isCraft(source) { return source === "craft"; })) {
    return "crafting " + count + " yourself";
  }
  if (sources.every(function isBuy(source) { return source !== "craft"; })) {
    return "buying " + count;
  }
  return "getting " + count + " another way";
}

export function routeSavingOf(found: RouteSwitch, stillToBuy: number): RouteSaving | null {
  if (!savesEnough(found.saving, stillToBuy)) {
    return null;
  }
  return { text: "Prices moved: " + switchVerb(found.choices) + " now saves " + formatMoney(Math.round(found.saving)) + ".", choices: found.choices };
}

function routeChoicesOf(stage: StageRow): StepRoutes {
  return stage.cheaperRoutes.choices;
}

function addStageEstimate(total: number, stage: StageRow): number {
  return total + stage.cheaperRoutes.estimate;
}

function addStageOpenNet(total: number, stage: StageRow): number {
  return total + stage.openNet;
}

const routeSwitches = keyedCache<RouteSwitch>();

function routeSwitchInputs(saved: SavedGuide, character: Character | null, skill: number | null, supply: Supply, choices: StepRoutes, currentNet: number): unknown[] {
  const ticks = JSON.stringify([saved.stepRoutes || {}, saved.materialChoices || {}, saved.doneSteps, saved.doneStepsAt || {}, saved.donePrep || [], saved.doneTasks || []]);
  const planInputs: unknown[] = [saved, saved.guide, snapshotOf(character), skill, ignoredCharactersOf(saved).join("|"), JSON.stringify(choices), currentNet, ticks];
  return planInputs.concat(crafterInputs(), supplyInputs(supply));
}

export function planRouteSwitch(saved: SavedGuide, stages: StageRow[], skill: number | null, character: Character | null): RouteSwitch {
  const choices = mergedRoutes(stages.map(routeChoicesOf));
  if (routeCount(choices) === 0 || !savesEnough(stages.reduce(addStageEstimate, 0), costStillToBuy(stages))) {
    return { saving: 0, choices: {} };
  }
  const supply = planSupply();
  const currentNet = stages.reduce(addStageOpenNet, 0);
  const entries = entriesFor(routeSwitches, routeSwitchInputs(saved, character, skill, supply, choices, currentNet));
  const known = entries.get(0);
  if (known !== undefined) {
    return known;
  }
  const found = routeSwitch(saved, crafterContext(character, saved.guide.profession, skill, ignoredCharactersOf(saved)), supply, choices, currentNet);
  entries.set(0, found);
  return found;
}

function trainingLine(rank: SkillRank, guide: Guide, trainedTo: number): string {
  if (!needsRankTraining(rank, guide.from, trainedTo)) {
    return "";
  }
  if (rankBookOf(guide.profession, rank.name) !== null) {
    return "First learn " + rank.name + " (from skill " + rank.trainFrom + ")";
  }
  return "First train " + rank.name + " (from skill " + rank.trainFrom + ", level " + rank.characterLevel + ")";
}

function trainersFor(planned: PlannedStage, guide: Guide, context: CrafterContext): RecipeSourceView | null {
  if (!needsRankTraining(planned.rank, guide.from, context.trainedTo)) {
    return null;
  }
  if (planned.heldBook !== null) {
    return heldBookSource(planned.heldBook, context.name);
  }
  return trainerSource(guide.profession, planned.rank.name);
}

function isFromPattern(lesson: PlannedLesson): lesson is PatternLesson {
  return lesson.teachingItemId !== null;
}

function isFromTrainer(lesson: GuideLesson): boolean {
  return lesson.teachingItemId === null;
}

function groupLines(group: ChecklistGroup): ChecklistLine[] {
  return group.lines;
}

function firstCraftLine(row: FirstCraftRow): ChecklistLine {
  return row.line;
}

function isLearned(row: LearnRow): boolean {
  return row.done;
}

function addStepTicks(counts: { done: number; total: number }, row: StepRow): { done: number; total: number } {
  let done = counts.done + checklistDone(row.firstCrafts.map(firstCraftLine)) + row.learn.filter(isLearned).length;
  const total = counts.total + row.learn.length + row.firstCrafts.length + row.prep.length + 1;
  for (const prep of row.prep) {
    if (prep.done) {
      done += 1;
    }
  }
  if (row.done) {
    done += 1;
  }
  return { done: done, total: total };
}

function stageProgress(groups: ChecklistGroup[], steps: StepRow[]): { done: number; total: number } {
  const lines = groups.flatMap(groupLines);
  return steps.reduce(addStepTicks, { done: checklistDone(lines), total: lines.length });
}

function progressText(counts: { done: number; total: number }): string {
  return counts.done + " of " + counts.total + " done";
}

function tickAllLabel(allBought: boolean): string {
  if (allBought) {
    return "Untick all";
  }
  return "Tick all";
}

type StageHeading = Pick<StageRow, "key" | "title" | "training" | "cost" | "moneyBack" | "salesBack" | "runningTotal">;

type CrafterFields = Pick<StageRow, "craftNumber" | "craftLook" | "craftName" | "progress" | "finished">;

type StageShopping = Pick<StageRow, "materials" | "hasMaterials" | "taking" | "altCrafts" | "allBought" | "tickAllLabel" | "stillToBuy" | "exportName" | "toBuy" | "hasToBuy">;

function stageFrom(rank: SkillRank, guide: Guide): number {
  return Math.max(rank.from, guide.from);
}

function stageMaterialRows(saved: SavedGuide, planned: PlannedStage, crafterName: string): MaterialRow[] {
  return planned.shopping.map(function rowOf(line) {
    return materialRow(saved, planned, line, crafterName);
  }).sort(compareByCost);
}

function patternLessonRows(guide: Guide, planned: PlannedStage): LessonRow[] {
  return planned.lessons.filter(isFromPattern).map(function rowOf(lesson) {
    return lessonRow(guide, lesson);
  });
}

function stageStepRows(saved: SavedGuide, planned: PlannedStage, context: CrafterContext): StepRow[] {
  const stockContext = Object.assign({}, context, { ignoredCharacters: context.ignoredCharacters.concat(planned.leftOut) });
  const steps = planned.steps.map(function rowOf(step) {
    return stepRow(saved, step, stockContext);
  });
  attachLearnRows(steps, learnRows(saved, planned.rank, planned.lessons.filter(isFromTrainer), context.knownRecipeIds));
  mergeNoSkillFirstCrafts(saved, steps, stockContext);
  return steps;
}

function stageRequirements(guide: Guide, planned: PlannedStage, skill: number | null, training: string, trainers: RecipeSourceView | null): RequirementRow[] {
  return requirementRows({ from: stageFrom(planned.rank, guide), skill: skill, training: training, trainingCost: planned.trainingCost, trainers: trainers, tools: stageTools(guide.profession, planned.steps) });
}

function stageHeading(guide: Guide, planned: PlannedStage, training: string): StageHeading {
  const rank = planned.rank;
  return { key: rank.name, title: rank.name + " " + stageFrom(rank, guide) + " → " + Math.min(rank.to, guide.to), training: training, cost: planned.cost, moneyBack: planned.moneyBack, salesBack: planned.salesBack, runningTotal: planned.runningTotal };
}

function crafterFields(name: string, groups: ChecklistGroup[], steps: StepRow[], firstNumber: number): CrafterFields {
  const counts = stageProgress(groups, steps);
  return { craftNumber: firstNumber + groups.length, craftLook: characterLook(name), craftName: crafterTitle(name), progress: progressText(counts), finished: counts.total > 0 && counts.done === counts.total };
}

export interface StageView {
  wrapperTag: string;
  headTag: string;
  hasGroups: boolean;
}

export function professionGuideStageView(stage: StageRow): StageView {
  return { wrapperTag: foldWrapperTag(stage.finished), headTag: foldHeadTag(stage.finished, "header"), hasGroups: stage.groups.length > 0 };
}

function isDoneStep(step: { done: boolean }): boolean {
  return step.done;
}

function addUnpaidTraining(total: number, row: RequirementRow): number {
  if (row.key !== TRAINING_REQUIREMENT || row.met) {
    return total;
  }
  return total + row.cost;
}

function unpaidTraining(requirements: RequirementRow[], steps: StepRow[]): number {
  if (steps.some(isDoneStep)) {
    return 0;
  }
  return requirements.reduce(addUnpaidTraining, 0);
}

function neededLessonFees(row: LearnRow, stillCrafted: Set<number>): number {
  let total = 0;
  for (const lesson of row.unpaid) {
    if (stillCrafted.has(lesson.recipeId)) {
      total += lesson.cost;
    }
  }
  return total;
}

function unpaidLessonFees(steps: StepRow[], stillCrafted: Set<number>): number {
  let total = 0;
  for (const step of steps) {
    for (const row of step.learn) {
      total += neededLessonFees(row, stillCrafted);
    }
  }
  return total;
}

function unpaidFees(requirements: RequirementRow[], steps: StepRow[], stillCrafted: Set<number>): number {
  return unpaidTraining(requirements, steps) + unpaidLessonFees(steps, stillCrafted);
}

function stageShopping(guide: Guide, planned: PlannedStage, materials: MaterialRow[], groups: ChecklistGroup[], fees: number): StageShopping {
  const crafterBuys = materials.filter(isBoughtByCharacter(""));
  const allBought = crafterBuys.length > 0 && crafterBuys.every(isBoughtRow);
  return {
    materials: materials,
    hasMaterials: crafterBuys.length > 0,
    taking: planned.taking,
    altCrafts: planned.altCrafts,
    allBought: allBought,
    tickAllLabel: tickAllLabel(allBought),
    stillToBuy: materials.reduce(addUnboughtCost, 0) + planned.laterCost + unpaidPostage(groups) + fees,
    exportName: guide.profession + " " + planned.rank.name,
    toBuy: crafterBuys.filter(isNotBoughtRow).map(exportLine),
    hasToBuy: !allBought && crafterBuys.length > 0
  };
}

function stageRow(saved: SavedGuide, planned: PlannedStage, context: CrafterContext, firstNumber: number, stillCrafted: Set<number>, materials: MaterialRow[], altParts: AltPart[], supply: Supply): StageRow {
  const guide = saved.guide;
  const trainers = trainersFor(planned, guide, context);
  const training = trainingLine(planned.rank, guide, context.trainedTo);
  const lessons = patternLessonRows(guide, planned);
  const steps = stageStepRows(saved, planned, context);
  const groups = checklistGroups(saved, { rankName: planned.rank.name, ownName: context.name, ownTally: planned.tallies.find(isOwnTally(context.name)), altParts: altParts, materials: materials, patterns: lessons, vendorTips: planned.vendorTips, knownRecipeIds: context.knownRecipeIds, lookOf: characterLook, firstNumber: firstNumber });
  const requirements = stageRequirements(guide, planned, context.skill, training, trainers);
  const shopping = stageShopping(guide, planned, materials, groups, unpaidFees(requirements, steps, stillCrafted) + unboughtPatterns(groups, stillCrafted));
  return Object.assign(
    stageHeading(guide, planned, training),
    { steps: steps, requirements: requirements, hasRequirements: requirements.length > 0, groups: groups },
    crafterFields(context.name, groups, steps, firstNumber),
    shopping,
    { cheaperRoutes: cheaperRoutes(planned.steps, context, guide.profession, supply, saved.materialChoices || {}), openNet: openNetCost(planned.steps) }
  );
}

export function stageRows(saved: SavedGuide, skill: number | null, character: Character | null): StageRow[] {
  const context = crafterContext(character, saved.guide.profession, skill, ignoredCharactersOf(saved));
  const rows: StageRow[] = [];
  let nextNumber = 1;
  const supply = planSupply();
  const stages = planStages(saved, context, supply);
  const stillCrafted = recipesStillCrafted(stages);
  const alts = stages.map(function altsOf(planned): StageAlts {
    return { rankName: planned.rank.name, stepsDone: planned.steps.length > 0 && planned.steps.every(isDoneStep), tallies: planned.tallies, materials: stageMaterialRows(saved, planned, context.name), vendorTips: planned.vendorTips };
  });
  const parts = altPartsByStage(alts, context.name);
  stages.forEach(function addRow(planned, index) {
    const materials = stageMaterials(alts[index], parts[index]).sort(compareByCost);
    const row = stageRow(saved, planned, context, nextNumber, stillCrafted, materials, parts[index], supply);
    nextNumber = row.craftNumber + 1;
    rows.push(row);
  });
  return rows;
}

function keyOfRow(row: MaterialRow): string {
  return row.key;
}

export function toggleStageBought(saved: SavedGuide, stage: StageRow): void {
  setBoughtTicks(saved, stage.materials.filter(isBoughtByCharacter("")).map(keyOfRow), !stage.allBought);
}

export interface ShoppingRow {
  key: number;
  itemId: number;
  count: number;
  fromVendor: boolean;
  quantity: string;
  cost: number;
  hasPrice: boolean;
}

function compareShoppingRows(first: ShoppingRow, second: ShoppingRow): number {
  return second.cost - first.cost;
}

export function shoppingRows(stages: StageRow[]): ShoppingRow[] {
  const rows = new Map<number, ShoppingRow>();
  for (const stage of stages) {
    for (const material of stage.materials) {
      if (material.bought) {
        continue;
      }
      const row = rows.get(material.itemId) || { key: material.itemId, itemId: material.itemId, count: 0, fromVendor: material.fromVendor, quantity: "", cost: 0, hasPrice: material.hasPrice };
      row.cost += material.cost;
      row.count += material.count;
      row.quantity = row.count + "×";
      rows.set(material.itemId, row);
    }
  }
  return Array.from(rows.values()).sort(compareShoppingRows);
}

export interface CharacterTaking {
  key: string;
  character: string;
  look: CharacterLook;
  rows: TakingRow[];
  included: boolean;
}

function sendsToAnAlt(row: TakingRow): boolean {
  return row.recipient !== "";
}

function craftsFirst(row: TakingRow): boolean {
  return row.note !== "";
}

function groupOrder(group: CharacterTaking): number {
  if (group.rows.some(sendsToAnAlt)) {
    return 0;
  }
  if (group.rows.some(craftsFirst)) {
    return 1;
  }
  return 2;
}

function compareByCharacter(first: CharacterTaking, second: CharacterTaking): number {
  return groupOrder(first) - groupOrder(second) || first.character.localeCompare(second.character);
}

function altCraftsOfStage(stage: StageRow): AltCraft[] {
  return stage.altCrafts;
}

function altCraftNote(craft: AltCraft, hasStock: boolean): string {
  let note = "craft " + craft.crafts;
  if (hasStock) {
    note += " more";
  } else {
    note += "× " + craftingItem(craft.itemId).name;
  }
  const makes = craftsNote(craft.crafts, craft.made);
  if (makes) {
    note += " (" + makes + ")";
  }
  for (const itemId of Object.keys(craft.buys)) {
    note += ", buy " + craft.buys[itemId] + "× " + craftingItem(Number(itemId)).name;
  }
  return note;
}

function addAltCraft(rows: Map<string, TakingRow>, craft: AltCraft): void {
  const key = craft.crafter + "|" + craft.itemId + "|";
  const sent = rows.get(key);
  if (sent !== undefined) {
    sent.note = altCraftNote(craft, true);
    return;
  }
  rows.set(key, { key: key, itemId: craft.itemId, character: craft.crafter, recipient: "", count: 0, placeCounts: {}, quantity: "", places: "", note: altCraftNote(craft, false) });
}

function ignoredGroup(name: string): CharacterTaking {
  return { key: name, character: name, look: characterLook(name), rows: [], included: false };
}

function compareNames(first: string, second: string): number {
  return first.localeCompare(second);
}

export function otherCharacterTaking(stages: StageRow[], character: Character | null, ignored: string[]): CharacterTaking[] {
  const ownName = nameOf(character);
  const byCharacter = new Map<string, Map<string, TakingRow>>();
  for (const row of summedTakingRows(stages)) {
    if (row.character === ownName && row.recipient === "") {
      continue;
    }
    const rows = byCharacter.get(row.character) || new Map<string, TakingRow>();
    rows.set(row.key, row);
    byCharacter.set(row.character, rows);
  }
  for (const craft of summedAltCrafts(stages.map(altCraftsOfStage))) {
    const rows = byCharacter.get(craft.crafter) || new Map<string, TakingRow>();
    addAltCraft(rows, craft);
    byCharacter.set(craft.crafter, rows);
  }
  const groups: CharacterTaking[] = [];
  byCharacter.forEach(function groupOf(rows, name) {
    groups.push({ key: name, character: name, look: characterLook(name), rows: Array.from(rows.values()), included: true });
  });
  return groups.sort(compareByCharacter).concat(ignored.slice().sort(compareNames).map(ignoredGroup));
}

export function bankTaking(stages: StageRow[], character: Character | null): TakingRow[] {
  const ownName = nameOf(character);
  const inBank: TakingRow[] = [];
  for (const row of summedTakingRows(stages)) {
    if (row.character !== ownName || row.recipient !== "") {
      continue;
    }
    const placeCounts: Record<string, number> = {};
    for (const place of ["bank", "mail"]) {
      if (row.placeCounts[place]) {
        placeCounts[place] = row.placeCounts[place];
      }
    }
    const count = (placeCounts.bank || 0) + (placeCounts.mail || 0);
    if (count > 0) {
      inBank.push(Object.assign({}, row, { count: count, placeCounts: placeCounts, quantity: count + "×", places: placesText(placeCounts) }));
    }
  }
  return inBank;
}

interface CharacterTakingView extends CharacterTaking {
  toggleClasses: string;
}

function toggleClasses(group: CharacterTaking): string {
  if (group.included) {
    return "guide-buy-place guide-character-name guide-character-toggle";
  }
  return "guide-buy-place guide-character-name guide-character-toggle guide-character-ignored";
}

function shoppingExportLine(row: ShoppingRow): ExportLine {
  return { itemId: row.itemId, quantity: row.count, fromVendor: row.fromVendor };
}

interface GuideSidebar {
  total: number;
  moneyBack: number;
  stillToBuy: number;
  crafterMoney: number | null;
  shopping: ShoppingRow[];
  otherCharacters: CharacterTaking[];
  bank: TakingRow[];
}

interface GuideSidebarView {
  net: number;
  moneyWhenShort: number | null;
  hasShopping: boolean;
  shoppingLabel: string;
  shoppingGroups: BuyGroup<ShoppingRow>[];
  shoppingExport: ExportLine[];
  hasOtherCharacters: boolean;
  otherCharactersLabel: string;
  otherCharacters: CharacterTakingView[];
  hasBank: boolean;
  bankLabel: string;
}

export function professionGuideSidebarView(sidebar: GuideSidebar): GuideSidebarView {
  return {
    net: sidebar.total - sidebar.moneyBack,
    moneyWhenShort: moneyWhenShort(sidebar.stillToBuy, sidebar.crafterMoney),
    hasShopping: sidebar.shopping.length > 0,
    shoppingLabel: "Everything still to buy (" + sidebar.shopping.length + ")",
    shoppingGroups: buyGroups(sidebar.shopping),
    shoppingExport: sidebar.shopping.map(shoppingExportLine),
    hasOtherCharacters: sidebar.otherCharacters.length > 0,
    otherCharactersLabel: "From your other characters (" + sidebar.otherCharacters.length + ")",
    otherCharacters: sidebar.otherCharacters.map(function withToggleClasses(group) {
      return Object.assign({}, group, { toggleClasses: toggleClasses(group) });
    }),
    hasBank: sidebar.bank.length > 0,
    bankLabel: "In your bank (" + sidebar.bank.length + ")"
  };
}

function addStageStillToBuy(total: number, stage: StageRow): number {
  return total + stage.stillToBuy;
}

export function costStillToBuy(stages: StageRow[]): number {
  return stages.reduce(addStageStillToBuy, 0);
}

export interface GuideSummary {
  title: string;
  made: string;
  total: number;
  moneyBack: number;
  salesBack: number;
  stuck: string;
}

export interface PlanTotals {
  total: number;
  moneyBack: number;
  salesBack: number;
}

interface StageTotals {
  cost: number;
  moneyBack: number;
  salesBack: number;
}

function addStageTotals(totals: PlanTotals, stage: StageTotals): PlanTotals {
  return { total: totals.total + stage.cost, moneyBack: totals.moneyBack + stage.moneyBack, salesBack: totals.salesBack + stage.salesBack };
}

function stageTotals(stages: StageTotals[]): PlanTotals {
  return stages.reduce(addStageTotals, { total: 0, moneyBack: 0, salesBack: 0 });
}

export function planTotals(saved: SavedGuide, skill: number | null, character: Character | null): PlanTotals {
  const context = crafterContext(character, saved.guide.profession, skill, ignoredCharactersOf(saved));
  return stageTotals(planStages(saved, context, planSupply()));
}

export interface PlanTab {
  path: PlanPath;
  title: string;
  open: boolean;
  hasPlan: boolean;
  busy: boolean;
  total: number;
  moneyBack: number;
  net: number;
  salesBack: number;
  showsRisk: boolean;
  numbersTitle: string;
  sameAsEasy: boolean;
}

const MIN_SHOWN_SALES_BACK = 100;

const PLAN_TAB_TITLES: Record<PlanPath, string> = { easy: "Sell to vendors", profit: "Use the auction house" };

const NUMBERS_TITLES: Record<PlanPath, string> = {
  easy: "What the plan costs, and what you get back selling what it makes to a vendor",
  profit: "What the plan costs, and what you get back selling what it makes on the auction house or to a vendor, or disenchanting it"
};

function planTabTitle(path: PlanPath): string {
  return PLAN_TAB_TITLES[path];
}

function planTab(path: PlanPath, totals: PlanTotals | null, open: boolean, busy: boolean): PlanTab {
  const tab: PlanTab = { path: path, title: planTabTitle(path), open: open, hasPlan: false, busy: busy, total: 0, moneyBack: 0, net: 0, salesBack: 0, showsRisk: false, numbersTitle: NUMBERS_TITLES[path], sameAsEasy: false };
  if (totals === null) {
    return tab;
  }
  return Object.assign(tab, { hasPlan: true, total: totals.total, moneyBack: totals.moneyBack, net: totals.total - totals.moneyBack, salesBack: totals.salesBack, showsRisk: !busy && totals.salesBack >= MIN_SHOWN_SALES_BACK });
}

function isSameAsEasy(tab: PlanTab, easy: PlanTab): boolean {
  return tab !== easy && tab.hasPlan && easy.hasPlan && !tab.busy && !easy.busy && tab.total === easy.total && tab.moneyBack === easy.moneyBack;
}

function isEasyTab(tab: PlanTab): boolean {
  return tab.path === "easy";
}

function markSameAsEasy(tabs: PlanTab[]): PlanTab[] {
  const easy = tabs.find(isEasyTab);
  if (easy === undefined) {
    return tabs;
  }
  for (const tab of tabs) {
    if (isSameAsEasy(tab, easy)) {
      tab.sameAsEasy = true;
      tab.showsRisk = false;
    }
  }
  return tabs;
}

export function planTabs(openPath: PlanPath, openTotals: PlanTotals | null, otherTotals: PlanTotals | null, busyKey: string): PlanTab[] {
  return markSameAsEasy(PLAN_PATHS.map(function tabOf(path) {
    if (path === openPath) {
      return planTab(path, openTotals, true, busyKey === "tab:" + path);
    }
    return planTab(path, otherTotals, false, busyKey === "tab:" + path);
  }));
}

function pricesText(createdAt: number): string {
  if (state.tsm === null) {
    return "Prices from " + shortDateTime(createdAt);
  }
  return "Planned " + shortDateTime(createdAt) + " · today's prices";
}

export function guideSummary(saved: SavedGuide, stages: StageRow[]): GuideSummary {
  const guide = saved.guide;
  const totals = stageTotals(stages);
  let stuck = "";
  if (guide.stuckAt !== null) {
    stuck = "No recipe with known prices gives skill at " + guide.stuckAt + ". Connect your WoW folder for more prices, or check the auction house for patterns.";
  }
  return {
    title: guide.profession + " " + guide.from + " → " + guide.to,
    made: pricesText(saved.createdAt),
    total: totals.total,
    moneyBack: totals.moneyBack,
    salesBack: totals.salesBack,
    stuck: stuck
  };
}

interface ProfessionPlanView {
  saved: SavedGuide;
  summary: GuideSummary;
  made: string;
  newPlan: NewPlanHint | null;
  routeSaving: RouteSaving | null;
  undoesNewPlan: boolean;
  stages: StageRow[];
  showsStageTotals: boolean;
  stillToBuy: number;
  crafterMoney: number | null;
  shopping: ShoppingRow[];
  otherCharacters: CharacterTaking[];
  bank: TakingRow[];
}

function moneyOf(character: Character | null): number | null {
  const snapshot = snapshotOf(character);
  if (snapshot === null || typeof snapshot.money !== "number") {
    return null;
  }
  return snapshot.money;
}

export function professionPlanView(): ProfessionPlanView | null {
  const character = selectedCharacter();
  const saved = savedGuide(character, guideForm.profession, openPlanPath());
  if (saved === null) {
    return null;
  }
  const skill = characterSkill(character, guideForm.profession);
  const stages = stageRows(saved, skill, character);
  const summary = guideSummary(saved, stages);
  return {
    saved: saved,
    summary: summary,
    made: madeLine(summary.made, skill),
    newPlan: newPlanHint(saved, character, skill),
    routeSaving: routeSavingOf(planRouteSwitch(saved, stages, skill, character), costStillToBuy(stages)),
    undoesNewPlan: canUndoNewPlan(character),
    stages: stages,
    showsStageTotals: stages.length > 1,
    stillToBuy: costStillToBuy(stages),
    crafterMoney: moneyOf(character),
    shopping: shoppingRows(stages),
    otherCharacters: otherCharacterTaking(stages, character, ignoredCharactersOf(saved)),
    bank: bankTaking(stages, character)
  };
}

export function otherPlanView(): PlanTotals | null {
  const character = selectedCharacter();
  const otherSaved = savedGuide(character, guideForm.profession, otherPlanPath(openPlanPath()));
  if (otherSaved === null) {
    return null;
  }
  return planTotals(otherSaved, characterSkill(character, guideForm.profession), character);
}

interface SkippedRecipeView extends SkippedRecipeRow {
  undoLabel: string;
}

function skippedRecipeViews(plan: ProfessionPlanView | null): SkippedRecipeView[] {
  if (plan === null) {
    return [];
  }
  return skippedRecipeRows(plan.saved).map(function withUndoLabel(row) {
    return Object.assign({}, row, { undoLabel: planningLabel("undo:" + row.recipeId, "Undo") });
  });
}

function openPlanTotals(plan: ProfessionPlanView | null): PlanTotals | null {
  if (plan === null) {
    return null;
  }
  return plan.summary;
}

interface PlanControlsView {
  showsTabs: boolean;
  tabs: PlanTab[];
  hasComparison: boolean;
  comparedRows: ComparisonRow[];
  comparedPlace: string;
  comparedNote: string;
  isMissingPlan: boolean;
  missingPlanText: string;
  missingPlanLabel: string;
  freshPlanLabel: string;
  busy: boolean;
  hasSkippedRecipes: boolean;
  skippedRecipes: SkippedRecipeView[];
  removedPlan: string;
}

export function planControlsView(plan: ProfessionPlanView | null, otherTotals: PlanTotals | null): PlanControlsView {
  const openPath = openPlanPath();
  const comparedRows = comparisonRows(selectedCharacter());
  const skippedRecipes = skippedRecipeViews(plan);
  return {
    showsTabs: plan !== null || otherTotals !== null || comparedRows.length > 0,
    tabs: planTabs(openPath, openPlanTotals(plan), otherTotals, planning.key),
    hasComparison: comparedRows.length > 0,
    comparedRows: comparedRows,
    comparedPlace: comparison.place,
    comparedNote: comparisonNote(openPath),
    isMissingPlan: plan === null && otherTotals !== null,
    missingPlanText: "There's no \"" + planTabTitle(openPath) + "\" plan for these skills yet.",
    missingPlanLabel: planningLabel("tab:" + openPath, "Make this plan"),
    freshPlanLabel: planningLabel("hint", "Make a new plan"),
    busy: planning.busy,
    hasSkippedRecipes: skippedRecipes.length > 0,
    skippedRecipes: skippedRecipes,
    removedPlan: removedPlanNotice(selectedCharacter())
  };
}
