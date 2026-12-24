import "./legacy.ts";
import type { Character, Settings } from "./types.ts";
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

function isLevel(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value);
}

function isSavedLeg(leg: unknown): boolean {
  return isObject(leg) && (leg.zone === null || typeof leg.zone === "string") && isLevel(leg.toLevel) && (leg.removedZones === undefined || Array.isArray(leg.removedZones));
}

function isSavedRoute(route: unknown): boolean {
  return isObject(route) && Array.isArray(route.legs) && route.legs.every(isSavedLeg) && (route.startLevel === null || route.startLevel === undefined || isLevel(route.startLevel));
}

function isPlanPick(pick: unknown): boolean {
  return isObject(pick) && isLevel(pick.itemId);
}

function validatedPicks(picks: unknown): unknown[] | null {
  if (Array.isArray(picks)) {
    return picks.filter(isPlanPick);
  }
  if (isPlanPick(picks)) {
    return [picks];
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

function isGuideStep(step: unknown): boolean {
  return isObject(step) && isLevel(step.recipeId) && isLevel(step.from) && isLevel(step.to) && isLevel(step.crafts) && Array.isArray(step.reagents);
}

function isSavedGuide(saved: unknown): boolean {
  if (!isObject(saved) || !isObject(saved.guide) || !Array.isArray(saved.doneSteps) || !Array.isArray(saved.boughtMaterials)) {
    return false;
  }
  const guide = saved.guide;
  return typeof guide.profession === "string" && Array.isArray(guide.steps) && guide.steps.every(isGuideStep) && Array.isArray(guide.lessons) && Array.isArray(guide.materials);
}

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
