import "./legacy.ts";
import type { Guide, GuideLesson, GuideSkipCost, GuideStep } from "./profession-guide.ts";
import type { Character, PrepTick, SavedGuide, Settings } from "./types.ts";
import { DEFAULT_LOOKAHEAD_LEVELS, MAX_LOOKAHEAD_LEVELS, defaultSettings } from "./state.ts";

export function clampedLookahead(value: unknown): number {
  const levels = Math.round(Number(value));
  if (!(levels >= 0)) {
    return DEFAULT_LOOKAHEAD_LEVELS;
  }
  return Math.min(MAX_LOOKAHEAD_LEVELS, levels);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function isNumber(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value);
}

function isSavedLeg(leg: unknown): boolean {
  return isObject(leg) && (leg.zone === null || typeof leg.zone === "string") && isNumber(leg.toLevel) && (leg.removedZones === undefined || Array.isArray(leg.removedZones));
}

function isSavedRoute(route: unknown): boolean {
  return isObject(route) && Array.isArray(route.legs) && route.legs.every(isSavedLeg) && (route.startLevel === null || route.startLevel === undefined || isNumber(route.startLevel));
}

function isPlanPick(pick: unknown): pick is Record<string, unknown> {
  return isObject(pick) && isNumber(pick.itemId);
}

function isEnchantId(value: unknown): boolean {
  return Number.isInteger(value) && Number(value) > 0;
}

function withoutBadValues(pick: Record<string, unknown>): Record<string, unknown> {
  if (pick.enchantId !== undefined && !isEnchantId(pick.enchantId)) {
    delete pick.enchantId;
  }
  if (pick.toBuy !== undefined && pick.toBuy !== true) {
    delete pick.toBuy;
  }
  return pick;
}

function validatedPicks(picks: unknown): unknown[] | null {
  if (Array.isArray(picks)) {
    return picks.filter(isPlanPick).map(withoutBadValues);
  }
  if (isPlanPick(picks)) {
    return [withoutBadValues(picks)];
  }
  return null;
}

function validatedPlans(plans: unknown): Record<string, Record<string, unknown[]>> {
  const valid: Record<string, Record<string, unknown[]>> = {};
  if (!isObject(plans)) {
    return valid;
  }
  for (const specKey of Object.keys(plans)) {
    const slots = plans[specKey];
    if (!isObject(slots)) {
      continue;
    }
    valid[specKey] = {};
    for (const slotKey of Object.keys(slots)) {
      const picks = validatedPicks(slots[slotKey]);
      if (picks !== null) {
        valid[specKey][slotKey] = picks;
      }
    }
  }
  return valid;
}

type Check = (value: unknown) => boolean;

function isText(value: unknown): boolean {
  return typeof value === "string";
}

function isYesOrNo(value: unknown): boolean {
  return typeof value === "boolean";
}

function isNumberOrNull(value: unknown): boolean {
  return value === null || isNumber(value);
}

function listOf(isEntry: Check): Check {
  return function isListOfThem(value: unknown): boolean {
    return Array.isArray(value) && value.every(isEntry);
  };
}

function recordOf(isEntry: Check): Check {
  return function isRecordOfThem(value: unknown): boolean {
    return isObject(value) && Object.values(value).every(isEntry);
  };
}

function optional(check: Check): Check {
  return function isMissingOrRight(value: unknown): boolean {
    return value === undefined || check(value);
  };
}

function shapeOf<Saved>(checks: { [Field in keyof Saved]-?: Check }): Check {
  return function hasShape(value: unknown): boolean {
    return isObject(value) && (Object.keys(checks) as (keyof Saved & string)[]).every(function isFieldRight(field) {
      return checks[field](value[field]);
    });
  };
}

const isNumberList = listOf(isNumber);
const isTextList = listOf(isText);
const isTimes = recordOf(isNumber);

function isNumberPair(value: unknown): boolean {
  return isNumberList(value) && (value as number[]).length === 2;
}

const isNumberPairList = listOf(isNumberPair);

const isGuideStep = shapeOf<GuideStep>({
  recipeId: isNumber,
  itemId: isNumberOrNull,
  from: isNumber,
  to: isNumber,
  crafts: isNumber,
  unitCost: isNumber,
  cost: isNumber,
  color: isText,
  reagents: isNumberPairList,
  tools: optional(isNumberList),
  toolCost: optional(isNumber),
  makes: optional(isNumber),
  craftedForPoints: optional(isNumberList),
  keptToSell: optional(isNumberList),
  keptHeld: optional(isNumberPairList),
  extraCrafts: optional(isNumberPairList),
  backSoFar: optional(isNumber),
  partsMade: optional(isNumberPairList)
});

const isGuideLesson = shapeOf<GuideLesson>({
  recipeId: isNumber,
  itemId: isNumberOrNull,
  learnAt: isNumber,
  teachingItemId: isNumberOrNull,
  cost: isNumber
});

const isGuideSkipCost = shapeOf<GuideSkipCost>({
  recipeId: isNumber,
  extra: isNumber,
  stuckAt: isNumberOrNull,
  spendsMore: optional(isNumber)
});

const isGuide = shapeOf<Guide>({
  profession: isText,
  from: isNumber,
  to: isNumber,
  steps: listOf(isGuideStep),
  lessons: listOf(isGuideLesson),
  total: isNumber,
  moneyBack: optional(isNumber),
  heldUsed: optional(isNumber),
  stuckAt: isNumberOrNull,
  usesCooldowns: optional(isYesOrNo),
  countsAuctionSales: optional(isYesOrNo),
  workingOvertimeRank: optional(isNumber),
  skippedRecipeIds: optional(isNumberList),
  leftOutRecipeIds: optional(isNumberList),
  skipCosts: optional(listOf(isGuideSkipCost))
});

const isPrepTick = shapeOf<PrepTick>({
  step: isNumber,
  itemId: isNumber,
  recipeId: isNumber,
  count: isNumber,
  at: optional(isNumber)
});

const isSavedGuide = shapeOf<SavedGuide>({
  createdAt: isNumber,
  guide: isGuide,
  doneSteps: isNumberList,
  doneStepsAt: optional(isTimes),
  donePrep: optional(listOf(isPrepTick)),
  doneTasks: optional(isTextList),
  doneTasksAt: optional(isTimes),
  boughtMaterials: isTextList,
  boughtAt: optional(isTimes),
  materialChoices: optional(recordOf(isText)),
  stepRoutes: optional(recordOf(recordOf(isText))),
  ignoredCharacters: optional(isTextList)
});

function validatedGuides(guides: unknown): Record<string, unknown> {
  const valid: Record<string, unknown> = {};
  if (!isObject(guides)) {
    return valid;
  }
  for (const profession of Object.keys(guides)) {
    if (isSavedGuide(guides[profession])) {
      valid[profession] = guides[profession];
    }
  }
  return valid;
}

const TEXT_CHOICES = ["playstyle", "spec", "gearFor", "feralForm"];

function keepValidParts(candidate: Record<string, unknown>): void {
  for (const key of TEXT_CHOICES) {
    if (candidate[key] !== undefined && typeof candidate[key] !== "string") {
      delete candidate[key];
    }
  }
  if (candidate.route !== undefined && !isSavedRoute(candidate.route)) {
    delete candidate.route;
  }
  if (candidate.plans !== undefined) {
    candidate.plans = validatedPlans(candidate.plans);
  }
  if (candidate.professionGuides !== undefined) {
    candidate.professionGuides = validatedGuides(candidate.professionGuides);
  }
  if (candidate.profitGuides !== undefined) {
    candidate.profitGuides = validatedGuides(candidate.profitGuides);
  }
}

function validatedCharacter(candidate: unknown): Character | null {
  if (!isObject(candidate) || typeof candidate.slug !== "string" || typeof candidate.displayName !== "string") {
    return null;
  }
  keepValidParts(candidate);
  const character = candidate as unknown as Character;
  if (!Array.isArray(character.hiddenItemIds)) {
    character.hiddenItemIds = [];
  }
  if (!Array.isArray(character.skippedDungeons)) {
    character.skippedDungeons = [];
  }
  if (character.maxGoldPerUpgrade !== undefined && character.maxGoldPerUpgrade !== null && !(Number(character.maxGoldPerUpgrade) >= 0)) {
    character.maxGoldPerUpgrade = null;
  }
  return character;
}

function validatedRemovals(value: unknown): Record<string, number> | null {
  if (!isObject(value)) {
    return null;
  }
  const removals: Record<string, number> = {};
  for (const slug of Object.keys(value)) {
    const removedAt = value[slug];
    if (typeof removedAt === "number" && removedAt >= 0) {
      removals[slug] = removedAt;
    }
  }
  return removals;
}

export function validatedSettings(imported: unknown): Settings | null {
  if (!isObject(imported) || !Array.isArray(imported.characters)) {
    return null;
  }
  const settings = defaultSettings();
  const slugs = new Set<string>();
  settings.lookaheadLevels = clampedLookahead(imported.lookaheadLevels);
  settings.usesOtherEnchanters = imported.usesOtherEnchanters !== false;
  for (const candidate of imported.characters) {
    const character = validatedCharacter(candidate);
    if (character === null) {
      return null;
    }
    if (!slugs.has(character.slug)) {
      slugs.add(character.slug);
      settings.characters.push(character);
    }
  }
  for (const character of settings.characters) {
    if (character.slug === imported.selectedCharacterSlug) {
      settings.selectedCharacterSlug = character.slug;
    }
  }
  if (settings.selectedCharacterSlug === null && settings.characters.length > 0) {
    settings.selectedCharacterSlug = settings.characters[0].slug;
  }
  if (imported.professionPlanPath === "easy" || imported.professionPlanPath === "profit") {
    settings.professionPlanPath = imported.professionPlanPath;
  }
  const removals = validatedRemovals(imported.removedCharacters);
  if (removals !== null) {
    settings.removedCharacters = removals;
  }
  return settings;
}
