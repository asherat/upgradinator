import "../legacy.ts";
import type { Candidate, Character, Item, PairedUpgradeOptions, SlotDefinition, Snapshot, UpgradeOptions } from "../types.ts";
import { compareUpgradeOptions, offPathCandidates } from "../upgrades.ts";
import { isPaired, plannedItemsBySlot } from "./gear-plan.ts";
import { selectedPlayer, state } from "../state.ts";
import { isAwaitingFirstRead } from "./missing-data.ts";

export interface SlotUpgradeRow {
  slotDefinition: SlotDefinition;
  best: Candidate | null;
  quicker: Candidate | null;
  onTheWay: Candidate | null;
  offPath: Candidate[];
  priority: number;
}

export interface PairedUpgradeRow {
  group: true;
  slotDefinition: SlotDefinition;
  parts: SlotUpgradeRow[];
  priority: number;
}

export type UpgradeRow = SlotUpgradeRow | PairedUpgradeRow;

function pairKey(slotDefinition: SlotDefinition): string {
  return [slotDefinition.key, slotDefinition.pairedWith || ""].sort().join("|");
}

function rankedRow(options: UpgradeOptions, offPath: Candidate[]): SlotUpgradeRow {
  return { slotDefinition: options.slotDefinition, best: options.best, quicker: options.quicker, onTheWay: options.onTheWay, offPath: offPath, priority: options.priority };
}

function offPathRow(slotDefinition: SlotDefinition, offPath: Candidate[]): SlotUpgradeRow {
  return { slotDefinition: slotDefinition, best: null, quicker: null, onTheWay: null, offPath: offPath, priority: offPath[0].gain };
}

function highestPriority(total: number, part: SlotUpgradeRow): number {
  return Math.max(total, part.priority);
}

function isListedSlot(slotDefinition: SlotDefinition): boolean {
  return !slotDefinition.cosmetic;
}

interface OffPathContext {
  character: Character;
  snapshot: Snapshot;
  planned: Record<string, Item[]>;
}

interface UpgradeRowList {
  rows: UpgradeRow[];
  groups: Map<string, PairedUpgradeRow>;
  shown: Set<string>;
}

function offPathOf(context: OffPathContext, slotDefinition: SlotDefinition): Candidate[] {
  return offPathCandidates(slotDefinition, context.snapshot, context.character, context.planned[slotDefinition.key] || [], state);
}

function rowWithOffPath(context: OffPathContext, part: UpgradeOptions): SlotUpgradeRow {
  return rankedRow(part, offPathOf(context, part.slotDefinition));
}

function pairedRow(entry: PairedUpgradeOptions, context: OffPathContext): PairedUpgradeRow {
  const parts = entry.parts.map(function partRow(part) {
    return rowWithOffPath(context, part);
  });
  return { group: true, slotDefinition: entry.slotDefinition, parts: parts, priority: entry.priority };
}

function addRankedRow(list: UpgradeRowList, entry: UpgradeOptions | PairedUpgradeOptions, context: OffPathContext): void {
  if (isPaired(entry)) {
    const group = pairedRow(entry, context);
    list.groups.set(pairKey(entry.slotDefinition), group);
    list.rows.push(group);
    return;
  }
  list.rows.push(rowWithOffPath(context, entry));
  list.shown.add(entry.slotDefinition.key);
}

function markPairedPartsShown(list: UpgradeRowList): void {
  for (const group of list.groups.values()) {
    for (const part of group.parts) {
      list.shown.add(part.slotDefinition.key);
    }
  }
}

function pairedGroup(list: UpgradeRowList, slotDefinition: SlotDefinition): PairedUpgradeRow {
  let group = list.groups.get(pairKey(slotDefinition));
  if (group === undefined) {
    group = { group: true, slotDefinition: slotDefinition, parts: [], priority: 0 };
    list.groups.set(pairKey(slotDefinition), group);
    list.rows.push(group);
  }
  return group;
}

function addOffPathRow(list: UpgradeRowList, slotDefinition: SlotDefinition, offPath: Candidate[]): void {
  if (offPath.length === 0) {
    return;
  }
  if (!slotDefinition.pairedWith) {
    list.rows.push(offPathRow(slotDefinition, offPath));
    return;
  }
  const group = pairedGroup(list, slotDefinition);
  group.parts.push(offPathRow(slotDefinition, offPath));
  group.priority = group.parts.reduce(highestPriority, 0);
}

export function upgradeRows(options: (UpgradeOptions | PairedUpgradeOptions)[], character: Character, snapshot: Snapshot): UpgradeRow[] {
  const context: OffPathContext = { character: character, snapshot: snapshot, planned: plannedItemsBySlot(character) };
  const list: UpgradeRowList = { rows: [], groups: new Map<string, PairedUpgradeRow>(), shown: new Set<string>() };
  for (const entry of options) {
    addRankedRow(list, entry, context);
  }
  markPairedPartsShown(list);
  for (const slotDefinition of window.GAME_RULES.equipmentSlots.filter(isListedSlot)) {
    if (!list.shown.has(slotDefinition.key)) {
      addOffPathRow(list, slotDefinition, offPathOf(context, slotDefinition));
    }
  }
  return list.rows.sort(compareUpgradeOptions);
}

export function hasOffPathRow(slotDefinition: SlotDefinition, character: Character, snapshot: Snapshot): boolean {
  return offPathOf({ character: character, snapshot: snapshot, planned: plannedItemsBySlot(character) }, slotDefinition).length > 0;
}

interface PriorityListEntry {
  key: string;
  options: UpgradeRow;
}

interface PriorityListView {
  character: Character;
  snapshot: Snapshot;
  entries: PriorityListEntry[];
  isEmpty: boolean;
}

function priorityListEntry(options: UpgradeRow): PriorityListEntry {
  return { key: options.slotDefinition.key, options: options };
}

export function priorityListView(): PriorityListView | null {
  const player = selectedPlayer();
  if (player === null) {
    return null;
  }
  const allOptions = (state.upgradeOptions || []) as (UpgradeOptions | PairedUpgradeOptions)[];
  const entries = upgradeRows(allOptions, player.character, player.snapshot).map(priorityListEntry);
  return { character: player.character, snapshot: player.snapshot, entries: entries, isEmpty: entries.length === 0 && !isAwaitingFirstRead() };
}
