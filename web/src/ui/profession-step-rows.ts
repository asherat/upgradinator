import "../legacy.ts";
import { anyRecipeById, bySharedTrainer, givesAPointEveryCraft, recipeById, recipeColor, recipeLevels, skillUpChance, stepName, workingOvertimeBonus } from "../profession-recipes.ts";
import type { RecipeColor, RecipeLevels, SkillRank, TrainerGroup } from "../profession-recipes.ts";
import type { Guide, GuideLesson, GuideStep } from "../profession-guide.ts";
import { INVENTORY_PLACES, craftingItem, isIgnoredCharacter } from "../crafting-plan.ts";
import { inventoryCharactersInScope } from "./price-scope.ts";
import type { PlanNode, Supply } from "../crafting-plan.ts";
import { combinedPart } from "../profession-plan.ts";
import { craftedHere, isCraftedInThisPlan, madeAboveCount, materialOptions, prepMaterials, stagePrepMaterials, stepMaterials } from "../profession-material-tree.ts";
import type { MaterialNode, MaterialOption } from "../profession-material-tree.ts";
import type { Cooldowns, CraftCount, CraftRun, CrafterContext, KeptFor, PlannedStep, PrepPart, StepMoneyBack, StepPart } from "../profession-plan.ts";
import { placesText } from "./inventory-text.ts";
import type { PrepTick, SavedGuide } from "../types.ts";
import { pricedChoice } from "./material-choice.ts";
import { gainOf } from "./money-amount.ts";
import type { MaterialChoice } from "./material-choice.ts";
import { recipeTrainerSource, visitableTrainerIds } from "./recipe-sources.ts";
import { classIconUrl, formatMoney, qualityClass } from "../prices.ts";
import type { Tooltip, TooltipLine } from "./tooltip.ts";
import type { RecipeSourceView } from "./recipe-sources.ts";
import { craftsNote, isTaskDone, partLine, skipPlanningKey, taskKey } from "./profession-checklist.ts";
import type { ChecklistItem, ChecklistLine } from "./profession-checklist.ts";
import { nameClassOf } from "./character-choice.ts";
import { planSupply } from "./price-scope.ts";
import { planning, planningLabel } from "./planning.ts";

interface SkillRange {
  key: string;
  name: string;
  range: string;
  classes: string;
  dotClasses: string;
}

export interface SkillBar {
  background: string;
  title: string;
  name: string;
  ranges: SkillRange[];
  sureText: string;
}

export interface PrepRow {
  key: string;
  itemId: number;
  range: string;
  crafts: string;
  bar: SkillBar;
  reagents: string;
  keep: string;
  materialTree: MaterialTreeRow[];
  done: boolean;
  tick: PrepTick;
}

interface ColorRun {
  color: string;
  from: number;
  to: number;
}

function colorRuns(levels: RecipeLevels | null, from: number, to: number, fallbackColor: string): ColorRun[] {
  if (levels === null) {
    return [{ color: fallbackColor, from: from, to: to }];
  }
  const runs: ColorRun[] = [];
  for (let skill = from; skill < to; skill += 1) {
    const color = recipeColor(levels, skill);
    const last = runs[runs.length - 1];
    if (last !== undefined && last.color === color) {
      last.to = skill + 1;
    } else {
      runs.push({ color: color, from: skill, to: skill + 1 });
    }
  }
  if (runs.length === 0) {
    runs.push({ color: fallbackColor, from: from, to: to });
  }
  return runs;
}

const BAR_BLEND_PERCENT = 3;

const COLOR_NAMES: Record<RecipeColor, string> = { orange: "Orange", yellow: "Yellow", green: "Green", grey: "Grey" };

function skillRange(color: RecipeColor, start: number, end: number | null, from: number, to: number): SkillRange {
  let range = "from " + start;
  let isInStep = start < to;
  if (end !== null) {
    range = start + " – " + end;
    isInStep = start < to && end >= from;
  }
  let classes = "tooltip-line skill-range";
  if (!isInStep) {
    classes += " tooltip-irrelevant";
  }
  return { key: color, name: COLOR_NAMES[color], range: range, classes: classes, dotClasses: "skill-dot skill-dot-" + color };
}

function skillRanges(levels: RecipeLevels | null, from: number, to: number): SkillRange[] {
  if (levels === null) {
    return [];
  }
  const ranges: SkillRange[] = [];
  const colors: RecipeColor[] = ["orange", "yellow", "green"];
  colors.forEach(function addRange(color, index) {
    const start = levels[index];
    const next = levels[index + 1];
    if (next > start) {
      ranges.push(skillRange(color, start, next - 1, from, to));
    }
  });
  ranges.push(skillRange("grey", levels[3], null, from, to));
  return ranges;
}

function sureText(levels: RecipeLevels | null, chanceBonus: number): string {
  if (levels === null) {
    return "";
  }
  let end = levels[0] - 1;
  while (end + 1 < levels[3] && skillUpChance(levels, end + 1, chanceBonus) >= 1) {
    end += 1;
  }
  if (end < levels[0]) {
    return "";
  }
  let text = "Every craft gives a point from " + levels[0] + " to " + end;
  if (end === levels[0]) {
    text = "Every craft gives a point at " + end;
  }
  if (end > levels[1]) {
    text += " (with Working Overtime)";
  }
  return text;
}

function skillBar(levels: RecipeLevels | null, from: number, to: number, fallbackColor: string, name: string, chanceBonus: number): SkillBar {
  const runs = colorRuns(levels, from, to, fallbackColor);
  const total = Math.max(1, to - from);
  const stops: string[] = [];
  const titles: string[] = [];
  runs.forEach(function addRun(run, index) {
    const start = ((run.from - from) / total) * 100;
    const end = ((run.to - from) / total) * 100;
    let blend = 0;
    if (index > 0) {
      blend = BAR_BLEND_PERCENT;
    }
    stops.push("var(--bar-" + run.color + ") " + Math.min(end, start + blend).toFixed(1) + "%");
    stops.push("var(--bar-" + run.color + ") " + end.toFixed(1) + "%");
    titles.push(run.color + " " + run.from + "–" + run.to);
  });
  return { background: "linear-gradient(90deg, " + stops.join(", ") + ")", title: titles.join(", "), name: name, ranges: skillRanges(levels, from, to), sureText: sureText(levels, chanceBonus) };
}

export interface LearnRow {
  key: string;
  at: number;
  tickKey: string;
  range: string;
  learnable: string;
  items: ChecklistItem[];
  names: string;
  cost: number;
  unpaid: GuideLesson[];
  source: RecipeSourceView | null;
  done: boolean;
}

export interface StepRow {
  key: string;
  indexes: number[];
  step: GuideStep;
  from: number;
  craftsText: string;
  craftsHint: string;
  firstBatch: string;
  firstBatchHint: string;
  learn: LearnRow[];
  prep: PrepRow[];
  bar: SkillBar;
  done: boolean;
  firstCrafts: FirstCraftRow[];
  keep: string;
  uses: string;
  moneyBack: StepMoneyBackView | null;
  cooldown: string;
  recipe: Tooltip;
  materialTree: MaterialTreeRow[];
}

export interface FirstCraftRow {
  line: ChecklistLine;
  ticks: PrepTick[];
  materialTree: MaterialTreeRow[];
  itemId: number;
  crafts: CraftRun[];
  steps: PlannedStep[];
}

export interface MaterialTreeRow {
  key: string;
  itemId: number;
  count: string;
  status: string;
  fixedSource: string;
  options: MaterialChoice[];
  owners: Tooltip;
  children: MaterialTreeRow[];
  hasChildren: boolean;
}

function sourceChoice(option: MaterialOption): MaterialChoice {
  return pricedChoice({ mode: option.source, pressed: option.chosen, recommended: option.recommended, crafter: option.crafter }, option.cost);
}

function ownersTooltip(itemId: number, context: CrafterContext): Tooltip {
  const lines: TooltipLine[] = [];
  for (const owner of inventoryCharactersInScope()) {
    if (isIgnoredCharacter(owner.name, context.name, context.ignoredCharacters)) {
      continue;
    }
    const counts: Record<string, number> = {};
    for (const place of INVENTORY_PLACES) {
      const count = owner[place][itemId];
      if (count) {
        counts[place] = count;
      }
    }
    if (Object.keys(counts).length > 0) {
      lines.push({ className: "owner-line", iconUrl: classIconUrl(owner.classKey), name: owner.name, nameClass: nameClassOf(owner.classKey), text: ": " + placesText(counts) });
    }
  }
  if (lines.length === 0) {
    lines.push({ className: "muted", text: "None of your characters has any." });
  }
  return { title: craftingItem(itemId).name, titleClass: "", subtitle: "Owned by your characters", lines: lines };
}

function materialStatus(owned: number, needed: number): string {
  if (owned >= needed) {
    return "material-row material-complete";
  }
  if (owned > 0) {
    return "material-row material-partial";
  }
  return "material-row material-none";
}

function fixedSourceText(node: PlanNode, options: MaterialChoice[], profession: string): string {
  if (node.quantity - node.ownUsed <= 0) {
    return "Owned";
  }
  if (isCraftedInThisPlan(node, profession)) {
    return "You craft it";
  }
  if (options.length > 0) {
    return "";
  }
  return "No price";
}

function madeAboveRow(node: PlanNode, key: string, context: CrafterContext): MaterialTreeRow {
  const made = madeAboveCount(node);
  const have = node.ownUsed + craftedHere(node);
  let fixedSource = "Made in the step above";
  if (have > made) {
    fixedSource = made + " made in the step above";
  }
  return {
    key: key,
    itemId: node.itemId,
    count: have + " / " + node.quantity + " ×",
    status: materialStatus(have, node.quantity),
    fixedSource: fixedSource,
    options: [],
    owners: ownersTooltip(node.itemId, context),
    children: [],
    hasChildren: false
  };
}

function materialTreeRow(material: MaterialNode, context: CrafterContext, profession: string, key: string, supply: Supply): MaterialTreeRow {
  const node = material.node;
  if (material.madeAbove) {
    return madeAboveRow(node, key, context);
  }
  const options = materialOptions(node, context, profession, supply).map(sourceChoice);
  const children = material.children.map(function childRow(child, index) {
    return materialTreeRow(child, context, profession, key + "." + index, supply);
  });
  return {
    key: key,
    itemId: node.itemId,
    count: node.ownUsed + " / " + node.quantity + " ×",
    status: materialStatus(node.ownUsed, node.quantity),
    fixedSource: fixedSourceText(node, options, profession),
    options: options,
    owners: ownersTooltip(node.itemId, context),
    children: children,
    hasChildren: children.length > 0
  };
}

function hasRestOfSameItem(material: MaterialNode, materials: MaterialNode[]): boolean {
  return material.madeAbove && materials.some(function isRestOfSameItem(other) {
    return !other.madeAbove && other.node.itemId === material.node.itemId;
  });
}

function madeAbovePartOf(material: MaterialNode, materials: MaterialNode[]): MaterialNode | null {
  if (material.madeAbove) {
    return null;
  }
  for (const other of materials) {
    if (other.madeAbove && other.node.itemId === material.node.itemId) {
      return other;
    }
  }
  return null;
}

function withMadeAbovePart(row: MaterialTreeRow, made: MaterialNode, rest: MaterialNode): MaterialTreeRow {
  const have = made.node.ownUsed + craftedHere(made.node) + rest.node.ownUsed;
  const quantity = made.node.quantity + rest.node.quantity;
  const notes = [madeAboveCount(made.node) + " made in the step above"];
  if (row.fixedSource !== "") {
    notes.push(row.fixedSource);
  }
  return Object.assign({}, row, { count: have + " / " + quantity + " ×", status: materialStatus(have, quantity), fixedSource: notes.join(" · ") });
}

function materialTreeRows(materials: MaterialNode[], context: CrafterContext, guide: Guide, keyPrefix: string): MaterialTreeRow[] {
  const rows: MaterialTreeRow[] = [];
  const supply = planSupply(guide);
  for (const material of materials) {
    if (hasRestOfSameItem(material, materials)) {
      continue;
    }
    const row = materialTreeRow(material, context, guide.profession, keyPrefix + material.group, supply);
    const made = madeAbovePartOf(material, materials);
    if (made === null) {
      rows.push(row);
    } else {
      rows.push(withMadeAbovePart(row, made, material));
    }
  }
  return rows;
}

const COOLDOWN_UNITS: [number, string][] = [[86400, "day"], [3600, "hour"], [60, "minute"]];

function durationText(seconds: number): string {
  for (const unit of COOLDOWN_UNITS) {
    if (seconds >= unit[0]) {
      const amount = Math.round(seconds / unit[0]);
      if (amount === 1) {
        return "1 " + unit[1];
      }
      return amount + " " + unit[1] + "s";
    }
  }
  return seconds + " seconds";
}

function cooldownText(cooldowns: Cooldowns): string {
  if (cooldowns.crafts <= 1) {
    return "";
  }
  return "Cooldowns: " + cooldowns.crafts + " crafts here have one, about " + durationText(cooldowns.waiting - cooldowns.longest) + " of waiting in all";
}

function recipeTooltip(profession: string, step: GuideStep): Tooltip {
  const recipe = recipeById(profession, step.recipeId);
  let makes = 1;
  if (recipe !== null) {
    makes = recipe.quantity;
  }
  let subtitle = "One craft makes " + makes + " and takes:";
  let titleClass = "";
  if (step.itemId === null) {
    subtitle = "One enchant takes:";
  } else {
    titleClass = qualityClass(craftingItem(step.itemId).quality);
  }
  return {
    title: stepName(step.recipeId, step.itemId),
    titleClass: titleClass,
    subtitle: subtitle,
    lines: step.reagents.map(function lineOf(reagent) {
      return { className: "", text: reagent[1] + "× " + craftingItem(reagent[0]).name };
    })
  };
}

function countsText(counts: CraftCount[]): string {
  return counts.map(function countText(entry) {
    return entry.count + "× " + craftingItem(entry.itemId).name;
  }).join(", ");
}

function prepRow(part: PrepPart, planned: PlannedStep, context: CrafterContext, guide: Guide, chanceBonus: number): PrepRow {
  const levels = recipeLevels(part.recipe.id) as RecipeLevels;
  return {
    key: "prep:" + part.itemId + ":" + part.ticked,
    itemId: part.itemId,
    range: part.from + " → " + part.to,
    crafts: part.count + "×",
    bar: skillBar(levels, part.from, part.to, recipeColor(levels, part.from), stepName(part.recipe.id, part.itemId), chanceBonus),
    reagents: part.recipe.reagents.map(function reagentLine(reagent) {
      return reagent[1] * part.count + "× " + craftingItem(reagent[0]).name;
    }).join(", "),
    keep: "Keep them for the " + stepName(planned.step.recipeId, planned.step.itemId),
    materialTree: materialTreeRows(prepMaterials(planned, part.itemId), context, guide, "prep:" + part.itemId + ":"),
    done: part.ticked,
    tick: part.tick
  };
}

interface KeptRun {
  recipeId: number;
  itemId: number | null;
  spareItemId: number | null;
  from: number;
  to: number;
  count: number;
}

function keptRun(entry: KeptFor): KeptRun {
  return { recipeId: entry.step.recipeId, itemId: entry.step.itemId, spareItemId: entry.spareItemId, from: entry.step.from, to: entry.step.to, count: entry.count };
}

function keptRuns(kept: KeptFor[]): KeptRun[] {
  const runs: KeptRun[] = [];
  for (const entry of kept) {
    const continued = runs.find(function continuesInto(run) {
      return run.recipeId === entry.step.recipeId && run.spareItemId === entry.spareItemId && run.to === entry.step.from;
    });
    if (continued === undefined) {
      runs.push(keptRun(entry));
    } else {
      continued.count += entry.count;
      continued.to = entry.step.to;
    }
  }
  return runs;
}

function spareName(run: KeptRun): string {
  if (run.spareItemId === null) {
    return "";
  }
  return " " + craftingItem(run.spareItemId).name;
}

function coins(copper: number): string {
  return formatMoney(Math.round(copper));
}

function auctionText(moneyBack: StepMoneyBack): string {
  const back = moneyBack.back;
  if (back.auction === null || back.saleRate <= 0 || back.sellable <= 0) {
    return "";
  }
  return "auction house " + coins(back.auction) + " after the cut, sells " + Math.round(back.saleRate * 100) + "%";
}

function isNotEmpty(text: string): boolean {
  return text !== "";
}

function wayOf(moneyBack: StepMoneyBack): string {
  const back = moneyBack.back;
  if (back.auction !== null && back.saleRate > 0 && back.sellable > 0 && back.auction > back.fallback) {
    return "auction house";
  }
  if (back.disenchant !== null && back.disenchant >= back.vendor) {
    return "disenchant";
  }
  return "vendor";
}

function netText(net: number): string {
  const gain = gainOf(net);
  if (gain > 0) {
    return "+" + coins(gain) + " back";
  }
  return "Net " + coins(net);
}

export interface StepMoneyBackView {
  total: number;
  label: string;
  net: number;
  detail: string;
  hover: string;
}

function moneyBackView(moneyBack: StepMoneyBack | null, cost: number): StepMoneyBackView | null {
  if (moneyBack === null) {
    return null;
  }
  const back = moneyBack.back;
  let disenchant = "";
  if (back.disenchant !== null) {
    disenchant = "disenchant " + coins(back.disenchant);
  }
  let vendor = "";
  if (back.vendor > 0) {
    vendor = "vendor " + coins(back.vendor);
  }
  const ways = [auctionText(moneyBack), disenchant, vendor].filter(isNotEmpty);
  const label = "Money back (" + wayOf(moneyBack) + ")";
  const detail = moneyBack.count + " × about " + coins(moneyBack.total / moneyBack.count) + ": " + ways.join(", ");
  const hover = "Cost " + coins(cost) + " · " + label + " " + coins(moneyBack.total) + " · " + netText(cost - moneyBack.total) + "\n" + detail;
  return { total: moneyBack.total, label: label, net: cost - moneyBack.total, detail: detail, hover: hover };
}

function keptText(part: StepPart): string {
  if (part.kept.length === 0) {
    return "";
  }
  return "Keep " + keptRuns(part.kept).map(function noteOf(run: KeptRun) {
    return run.count + spareName(run) + " for " + stepName(run.recipeId, run.itemId) + " (" + run.from + " → " + run.to + ")";
  }).join(", ");
}

function usedText(part: StepPart): string {
  if (part.used.length === 0) {
    return "";
  }
  return "Uses " + countsText(part.used) + " you made earlier";
}

function partCooldownText(part: StepPart): string {
  return cooldownText(part.cooldowns);
}

function pointsNote(craft: CraftRun): string {
  if (!craft.mayGivePoints) {
    return "no skill";
  }
  if (craft.crafts === 1) {
    return "may give a point";
  }
  return "may give points";
}

function addCraftRun(total: CraftRun, craft: CraftRun): CraftRun {
  return { itemId: total.itemId, crafts: total.crafts + craft.crafts, made: total.made + craft.made, mayGivePoints: total.mayGivePoints || craft.mayGivePoints, ticked: total.ticked && craft.ticked, tick: total.tick };
}

function tickOf(craft: CraftRun): PrepTick {
  return craft.tick;
}

function firstCraftRow(saved: SavedGuide, crafts: CraftRun[], steps: PlannedStep[], context: CrafterContext): FirstCraftRow {
  const total = crafts.slice(1).reduce(addCraftRun, crafts[0]);
  const note = [craftsNote(total.crafts, total.made), pointsNote(total)].filter(Boolean).join(", ");
  return {
    line: partLine("first:" + steps[0].index + ":" + total.itemId + ":" + total.ticked, total.ticked, "First craft", note, [{ key: "first|" + total.itemId, itemId: total.itemId, quantity: total.crafts + "×", detail: "" }]),
    ticks: crafts.map(tickOf),
    materialTree: materialTreeRows(stagePrepMaterials(steps, total.itemId), context, saved.guide, "first:" + total.itemId + ":"),
    itemId: total.itemId,
    crafts: crafts,
    steps: steps
  };
}

function firstCraftRows(saved: SavedGuide, planned: PlannedStep, context: CrafterContext): FirstCraftRow[] {
  return planned.firstCrafts.map(function rowOf(craft: CraftRun) {
    return firstCraftRow(saved, [craft], [planned], context);
  });
}

function givesNoSkill(row: FirstCraftRow): boolean {
  return row.crafts.every(function noPoints(craft) {
    return !craft.mayGivePoints;
  });
}

interface FirstCraftPlace {
  craft: FirstCraftRow;
  line: number;
}

function lastPartLine(craft: FirstCraftRow, madeAt: Map<number, number>): number {
  let last = 0;
  const recipe = anyRecipeById(craft.crafts[0].tick.recipeId);
  if (recipe !== null) {
    for (const reagent of recipe.reagents) {
      last = Math.max(last, madeAt.get(reagent[0]) || 0);
    }
  }
  return last;
}

export function mergeNoSkillFirstCrafts(saved: SavedGuide, rows: StepRow[], context: CrafterContext): void {
  const kept = new Map<string, FirstCraftPlace>();
  const grown = new Set<FirstCraftRow>();
  let line = 0;
  for (const row of rows) {
    const madeAt = new Map<number, number>();
    row.firstCrafts = row.firstCrafts.filter(function staysHere(craft) {
      const key = craft.itemId + ":" + craft.line.done;
      const earlier = kept.get(key);
      line += 1;
      madeAt.set(craft.itemId, line);
      if (!givesNoSkill(craft)) {
        return true;
      }
      if (earlier === undefined || lastPartLine(craft, madeAt) > earlier.line) {
        kept.set(key, { craft: craft, line: line });
        return true;
      }
      earlier.craft.crafts.push(...craft.crafts);
      earlier.craft.steps.push(...craft.steps);
      grown.add(earlier.craft);
      madeAt.set(craft.itemId, earlier.line);
      return false;
    });
  }
  function rebuilt(craft: FirstCraftRow): FirstCraftRow {
    if (!grown.has(craft)) {
      return craft;
    }
    return firstCraftRow(saved, craft.crafts, craft.steps, context);
  }
  for (const row of rows) {
    row.firstCrafts = row.firstCrafts.map(rebuilt);
  }
}


type Sureness = "sure" | "partsAdd" | "unsure";

function everyCraftGivesAPoint(saved: SavedGuide, planned: PlannedStep): boolean {
  const levels = recipeLevels(planned.step.recipeId);
  return levels !== null && givesAPointEveryCraft(levels, planned.from, planned.step.to, workingOvertimeBonus(saved.guide.workingOvertimeRank));
}

function surenessOf(saved: SavedGuide, planned: PlannedStep): Sureness {
  if (!everyCraftGivesAPoint(saved, planned)) {
    return "unsure";
  }
  if (planned.step.crafts < planned.step.to - planned.from) {
    return "partsAdd";
  }
  return "sure";
}

function craftsText(sureness: Sureness, planned: PlannedStep): string {
  if (sureness === "sure") {
    return planned.step.crafts + "×";
  }
  return "about " + planned.step.crafts + "×";
}

function craftsHint(sureness: Sureness, planned: PlannedStep): string {
  if (sureness === "sure") {
    return "Every craft gives a point";
  }
  if (sureness === "partsAdd") {
    return "Every craft gives a point and the parts above may give more: this is the average, craft until you reach " + planned.step.to;
  }
  return "Yellow and green crafts don't always give a point: this is the average, craft until you reach " + planned.step.to;
}

function firstBatchText(planned: PlannedStep): string {
  if (planned.firstBatch === null) {
    return "";
  }
  return planned.firstBatch + " first";
}

function firstBatchHint(planned: PlannedStep): string {
  if (planned.firstBatch === null) {
    return "";
  }
  let crafts = planned.firstBatch + " crafts first. When they're used up";
  if (planned.firstBatch === 1) {
    crafts = "1 craft first. When it's used up";
  }
  return "Buy for " + crafts + ", /reload: the plan then shows what's left to buy";
}

export function stepRow(saved: SavedGuide, planned: PlannedStep, context: CrafterContext): StepRow {
  const profession = saved.guide.profession;
  const step = planned.step;
  const chanceBonus = workingOvertimeBonus(saved.guide.workingOvertimeRank);
  const sureness = surenessOf(saved, planned);
  const part = combinedPart(planned.parts);
  return {
    key: planned.index + ":" + step.recipeId,
    indexes: planned.indexes,
    step: step,
    from: planned.from,
    craftsText: craftsText(sureness, planned),
    craftsHint: craftsHint(sureness, planned),
    firstBatch: firstBatchText(planned),
    firstBatchHint: firstBatchHint(planned),
    learn: [],
    prep: planned.prep.map(function rowOf(part) {
      return prepRow(part, planned, context, saved.guide, chanceBonus);
    }),
    bar: skillBar(recipeLevels(step.recipeId), planned.from, step.to, step.color, stepName(step.recipeId, step.itemId), chanceBonus),
    done: planned.done,
    firstCrafts: firstCraftRows(saved, planned, context),
    keep: keptText(part),
    uses: usedText(part),
    moneyBack: moneyBackView(planned.moneyBack, step.cost),
    cooldown: partCooldownText(part),
    recipe: recipeTooltip(profession, step),
    materialTree: materialTreeRows(stepMaterials(planned), context, saved.guide, "step:")
  };
}

function isCraftingItem(lesson: GuideLesson): boolean {
  return lesson.itemId !== null && Boolean(window.FOREVER_CRAFTING_ITEMS[lesson.itemId]);
}

export function lessonItemId(lesson: GuideLesson): number | null {
  if (isCraftingItem(lesson)) {
    return lesson.itemId;
  }
  return null;
}

function isNotCraftingItem(lesson: GuideLesson): boolean {
  return !isCraftingItem(lesson);
}

function learnableText(lessons: GuideLesson[], at: number): string {
  let earliest = at;
  for (const lesson of lessons) {
    const levels = recipeLevels(lesson.recipeId);
    if (levels !== null) {
      earliest = Math.min(earliest, levels[0]);
    }
  }
  if (earliest >= at) {
    return "";
  }
  return "learnable from " + earliest;
}

function learnRow(saved: SavedGuide, rank: SkillRank, at: number, group: TrainerGroup<GuideLesson>, index: number, knownRecipeIds: number[]): LearnRow {
  const lessons = group.lessons;
  const keyParts: (string | number)[] = ["learn", at];
  if (index > 0) {
    keyParts.push(lessons[0].recipeId);
  }
  const tickKey = taskKey(rank.name, keyParts);
  const unknown = lessons.filter(function isUnknown(lesson) {
    return knownRecipeIds.indexOf(lesson.recipeId) === -1;
  });
  const done = unknown.length === 0 || isTaskDone(saved, tickKey);
  return {
    key: keyParts.join(":"),
    at: at,
    tickKey: tickKey,
    range: "at " + at,
    learnable: learnableText(lessons, at),
    items: lessons.filter(isCraftingItem).map(function itemOf(lesson) {
      return { key: "learn|" + lesson.recipeId, itemId: lesson.itemId as number, quantity: "", detail: "" };
    }),
    names: lessons.filter(isNotCraftingItem).map(function nameOf(lesson) {
      return stepName(lesson.recipeId, lesson.itemId);
    }).join(", "),
    cost: lessons.reduce(addLessonFee, 0),
    unpaid: unpaidLessons(unknown, done),
    source: recipeTrainerSource(saved.guide.profession, rank.name, group.trainers),
    done: done
  };
}

export function learnRows(saved: SavedGuide, rank: SkillRank, lessons: GuideLesson[], knownRecipeIds: number[]): LearnRow[] {
  const bySkill = new Map<number, GuideLesson[]>();
  for (const lesson of lessons) {
    bySkill.set(lesson.learnAt, (bySkill.get(lesson.learnAt) || []).concat([lesson]));
  }
  return Array.from(bySkill.keys()).sort(compareNumbers).flatMap(function rowsAt(at) {
    return bySharedTrainer(bySkill.get(at) as GuideLesson[], visitableTrainerIds).map(function rowOf(group, index) {
      return learnRow(saved, rank, at, group, index, knownRecipeIds);
    });
  });
}

function compareNumbers(first: number, second: number): number {
  return first - second;
}

export function attachLearnRows(steps: StepRow[], rows: LearnRow[]): void {
  if (steps.length === 0) {
    return;
  }
  for (const row of rows) {
    const step = steps.find(function reaches(entry) {
      return entry.step.to > row.at;
    }) || steps[steps.length - 1];
    step.learn.push(row);
  }
}

function addLessonFee(total: number, lesson: GuideLesson): number {
  return total + lesson.cost;
}

function unpaidLessons(unknown: GuideLesson[], done: boolean): GuideLesson[] {
  if (done) {
    return [];
  }
  return unknown;
}

export function guideStepClasses(done: boolean): string {
  if (done) {
    return "guide-step panel guide-step-done";
  }
  return "guide-step panel";
}

export function learnStepClasses(done: boolean): string {
  if (done) {
    return "guide-step panel guide-learn-step guide-step-done";
  }
  return "guide-step panel guide-learn-step";
}

function knownCraftedItemId(itemId: number | null): number | null {
  if (itemId === null || !window.FOREVER_CRAFTING_ITEMS[itemId]) {
    return null;
  }
  return itemId;
}

function stepReagentsText(step: GuideStep): string {
  return step.reagents.map(function reagentLine(reagent) {
    return reagent[1] * step.crafts + "× " + craftingItem(reagent[0]).name;
  }).join(", ");
}

interface GuideStepView {
  rowClasses: string;
  range: string;
  knownItemId: number | null;
  name: string;
  hasMaterialTree: boolean;
  reagents: string;
}

export function professionGuideStepView(step: GuideStep, from: number, done: boolean, materialTree: MaterialTreeRow[]): GuideStepView {
  return {
    rowClasses: guideStepClasses(done),
    range: from + " → " + step.to,
    knownItemId: knownCraftedItemId(step.itemId),
    name: stepName(step.recipeId, step.itemId),
    hasMaterialTree: materialTree.length > 0,
    reagents: stepReagentsText(step)
  };
}

interface PrepStepView {
  rowClasses: string;
  hasMaterialTree: boolean;
}

export function prepStepView(prep: PrepRow): PrepStepView {
  return { rowClasses: guideStepClasses(prep.done), hasMaterialTree: prep.materialTree.length > 0 };
}

interface StepSkipView {
  label: string;
  busy: boolean;
}

export function stepSkipView(recipeId: number): StepSkipView {
  return { label: planningLabel(skipPlanningKey(recipeId), "Skip"), busy: planning.busy };
}

export function materialChevronClasses(isOpen: boolean): string {
  if (isOpen) {
    return "material-chevron material-chevron-open";
  }
  return "material-chevron";
}

export function materialExpandLabel(isOpen: boolean): string {
  if (isOpen) {
    return "Hide what it's made from";
  }
  return "Show what it's made from";
}
