import { ref } from "vue";
import "../legacy.ts";
import { buysForAnySpec } from "../buy-hidden.ts";
import { sourceStatus } from "../folder-data.ts";
import { itemById, itemName } from "../item-catalog.ts";
import type { Character, Item, Snapshot } from "../types.ts";
import { dungeonsWithUpgrades, upgradesForAnySpec } from "../upgrades.ts";
import { findCharacter, saveSettings, selectedCharacter, state } from "../state.ts";
import { redrawPage } from "./page-redraw.ts";

export interface UndoAction {
  slug: string;
  kind: "item" | "dungeon";
  itemId: number;
  dungeonName: string;
  text: string;
}

export const lastHidden = ref<UndoAction | null>(null);

export function undoNoticeView(): string | null {
  const character = selectedCharacter();
  const undo = lastHidden.value;
  if (undo === null || character === null || character.slug !== undo.slug) {
    return null;
  }
  return undo.text;
}

function rememberUndo(action: UndoAction): void {
  lastHidden.value = action;
}

export function hideItem(itemId: number): void {
  const character = selectedCharacter();
  if (character === null) {
    return;
  }
  if (!character.hiddenItemIds) {
    character.hiddenItemIds = [];
  }
  if (character.hiddenItemIds.indexOf(itemId) === -1) {
    character.hiddenItemIds.push(itemId);
    saveSettings();
  }
  rememberUndo({ slug: character.slug, kind: "item", itemId: itemId, dungeonName: "", text: "Hid " + itemName(itemId) + "." });
  redrawPage();
}

export function skipDungeon(dungeonName: string): void {
  const character = selectedCharacter();
  if (character === null) {
    return;
  }
  if (!character.skippedDungeons) {
    character.skippedDungeons = [];
  }
  if (character.skippedDungeons.indexOf(dungeonName) === -1) {
    character.skippedDungeons.push(dungeonName);
    saveSettings();
  }
  rememberUndo({ slug: character.slug, kind: "dungeon", itemId: 0, dungeonName: dungeonName, text: "Skipped " + dungeonName + ": its drops and quests no longer count." });
  redrawPage();
}

function isOtherValue<Value>(this: Value, value: Value): boolean {
  return value !== this;
}

function restoreItemFor(character: Character | null, itemId: number): void {
  if (character === null) {
    return;
  }
  character.hiddenItemIds = (character.hiddenItemIds || []).filter(isOtherValue, itemId);
  saveSettings();
  redrawPage();
}

function restoreDungeonFor(character: Character | null, dungeonName: string): void {
  if (character === null) {
    return;
  }
  character.skippedDungeons = (character.skippedDungeons || []).filter(isOtherValue, dungeonName);
  saveSettings();
  redrawPage();
}

export function restoreItem(itemId: number): void {
  restoreItemFor(selectedCharacter(), itemId);
}

export function restoreDungeon(dungeonName: string): void {
  restoreDungeonFor(selectedCharacter(), dungeonName);
}

export function canUndoHide(): boolean {
  return undoNoticeView() !== null;
}

export function undoLastHide(): void {
  const undo = lastHidden.value;
  lastHidden.value = null;
  if (undo === null) {
    return;
  }
  if (undo.kind === "item") {
    restoreItemFor(findCharacter(undo.slug), undo.itemId);
  } else {
    restoreDungeonFor(findCharacter(undo.slug), undo.dungeonName);
  }
}

function skippedDungeonsWithUpgrades(character: Character, snapshot: Snapshot): Set<string> {
  const skipped = character.skippedDungeons || [];
  if (state.questie === null) {
    return new Set(skipped);
  }
  return dungeonsWithUpgrades(skipped, character, snapshot, Number(state.settings.lookaheadLevels), state);
}

export interface PrunedNames {
  items: string[];
  dungeons: string[];
}

function hiddenItems(character: Character): Item[] {
  const items: Item[] = [];
  for (const itemId of character.hiddenItemIds || []) {
    const item = itemById(itemId);
    if (item !== null) {
      items.push(item);
    }
  }
  return items;
}

function areOnlyPricesUnread(): boolean {
  return ["found", "missing"].indexOf(sourceStatus("tsm")) === -1;
}

function itemIdOf(item: Item): number {
  return item.id;
}

function hiddenStillListed(character: Character, snapshot: Snapshot): Set<number> {
  const items = hiddenItems(character);
  if (areOnlyPricesUnread()) {
    return new Set(items.map(itemIdOf));
  }
  const lookaheadLevels = Number(state.settings.lookaheadLevels);
  return new Set([...upgradesForAnySpec(items, character, snapshot, lookaheadLevels, state), ...buysForAnySpec(items, character, snapshot, state)]);
}

export function pruneNotInterested(character: Character, snapshot: Snapshot): PrunedNames {
  const removedItems: string[] = [];
  const removedDungeons: string[] = [];
  const keptItems: number[] = [];
  const stillUpgrades = hiddenStillListed(character, snapshot);
  for (const itemId of character.hiddenItemIds || []) {
    if (stillUpgrades.has(itemId)) {
      keptItems.push(itemId);
    } else {
      removedItems.push(itemName(itemId));
    }
  }
  const keptDungeons: string[] = [];
  const stillWorthSkipping = skippedDungeonsWithUpgrades(character, snapshot);
  for (const dungeonName of character.skippedDungeons || []) {
    if (stillWorthSkipping.has(dungeonName)) {
      keptDungeons.push(dungeonName);
    } else {
      removedDungeons.push(dungeonName);
    }
  }
  character.hiddenItemIds = keptItems;
  character.skippedDungeons = keptDungeons;
  saveSettings();
  return { items: removedItems, dungeons: removedDungeons };
}

interface HiddenEntry {
  key: string;
  label: string;
  item: Item | null;
  restore: () => void;
}

function dungeonEntry(dungeonName: string): HiddenEntry {
  return {
    key: "dungeon-" + dungeonName,
    label: dungeonName + " (dungeon)",
    item: null,
    restore: function bringBackDungeon() {
      restoreDungeon(dungeonName);
    }
  };
}

function itemEntry(itemId: number): HiddenEntry {
  return {
    key: "item-" + itemId,
    label: "Item " + itemId,
    item: itemById(itemId),
    restore: function bringBackItem() {
      restoreItem(itemId);
    }
  };
}

interface NotInterestedView {
  entries: HiddenEntry[];
  hasEntries: boolean;
}

function hiddenEntries(character: Character | null): HiddenEntry[] {
  if (character === null) {
    return [];
  }
  return (character.skippedDungeons || []).map(dungeonEntry).concat((character.hiddenItemIds || []).map(itemEntry));
}

export function notInterestedView(): NotInterestedView {
  const entries = hiddenEntries(selectedCharacter());
  return { entries: entries, hasEntries: entries.length > 0 };
}
