import "./legacy.ts";
import { questieDetail } from "./item-catalog.ts";
import { questieQuestsForCharacter, questPickUpLevel } from "./quest-access.ts";
import type { FolderData, Item, SlotDefinition, Snapshot } from "./types.ts";

const ACCESSORY_SLOTS = ["CLOAK", "NECK", "FINGER", "TRINKET"];
export const OFF_HAND_WEAPONS = ["WEAPON", "WEAPONOFFHAND"];

export function armorTrainingLevel(className: string, armorType: string): number {
  const proficiencies = window.GAME_RULES.classProficiencies[className];
  if (!proficiencies || !proficiencies.armorFromLevel) {
    return 0;
  }
  return proficiencies.armorFromLevel[armorType] || 0;
}

export function isAccessory(item: Item): boolean {
  return ACCESSORY_SLOTS.indexOf(item.slot) !== -1;
}

export function armorTypeOf(item: Item): string | null {
  if (item.itemClass !== "Armor" || isAccessory(item)) {
    return null;
  }
  return item.itemSubclass;
}

export function itemUsableLevel(item: Item, snapshot: Snapshot, folder: FolderData): number {
  let level = itemRequiredLevel(item, snapshot, folder);
  const armorType = armorTypeOf(item);
  if (armorType !== null) {
    level = Math.max(level, armorTrainingLevel(snapshot.className, armorType));
  }
  return level;
}

function dualWieldLevel(className: string): number {
  const proficiencies = window.GAME_RULES.classProficiencies[className];
  if (!proficiencies) {
    return 0;
  }
  return proficiencies.dualWieldFromLevel || 0;
}

export function usableLevelIn(slotDefinition: SlotDefinition, item: Item, snapshot: Snapshot, folder: FolderData): number {
  const level = itemUsableLevel(item, snapshot, folder);
  if (slotDefinition.key === "OFF_HAND" && OFF_HAND_WEAPONS.indexOf(item.slot) !== -1) {
    return Math.max(level, dualWieldLevel(snapshot.className));
  }
  return level;
}

export function levelWorn(item: Item, snapshot: Snapshot, folder: FolderData): number {
  return Math.max(snapshot.level, itemUsableLevel(item, snapshot, folder));
}

function itemRequiredLevel(item: Item, snapshot: Snapshot, folder: FolderData): number {
  const usableLevel = item.usableLevel || 1;
  if (!item.levelEstimated) {
    return usableLevel;
  }
  const detail = questieDetail(item, folder);
  if (detail === null || folder.questie === null) {
    return usableLevel;
  }
  let lowestQuestLevel = 0;
  for (const quest of questieQuestsForCharacter(detail, snapshot, folder.questie)) {
    const pickUpLevel = questPickUpLevel(quest);
    if (pickUpLevel > 0 && (lowestQuestLevel === 0 || pickUpLevel < lowestQuestLevel)) {
      lowestQuestLevel = pickUpLevel;
    }
  }
  if (lowestQuestLevel > 0) {
    return lowestQuestLevel;
  }
  return usableLevel;
}

export function isLevelEstimated(item: Item, snapshot: Snapshot, folder: FolderData): boolean {
  return Boolean(item.levelEstimated) && itemRequiredLevel(item, snapshot, folder) === item.usableLevel && itemUsableLevel(item, snapshot, folder) === item.usableLevel;
}
