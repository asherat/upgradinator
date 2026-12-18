import "./legacy.ts";
import type { Character, Settings } from "./types.ts";
import { DEFAULT_LOOKAHEAD_LEVELS, MAX_LOOKAHEAD_LEVELS, defaultSettings } from "./state.ts";
import { renameSplitDungeons } from "./route.ts";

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

function validatedCharacter(candidate: unknown): Character | null {
  if (!isObject(candidate) || typeof candidate.slug !== "string" || typeof candidate.displayName !== "string") {
    return null;
  }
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
  renameSplitDungeons(character);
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
  settings.lookaheadLevels = clampedLookahead(imported.lookaheadLevels);
  for (const candidate of imported.characters) {
    const character = validatedCharacter(candidate);
    if (character === null) {
      return null;
    }
    settings.characters.push(character);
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
