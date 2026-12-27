import "./legacy.ts";
import { questieDetail } from "./item-catalog.ts";
import { questieQuestsForCharacter, questPickUpLevel } from "./quest-access.ts";
import type { FolderData, Item, Snapshot } from "./types.ts";

const ACCESSORY_SLOTS = ["CLOAK", "NECK", "FINGER", "TRINKET"];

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
