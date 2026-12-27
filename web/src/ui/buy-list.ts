import "../legacy.ts";
import { canBeEnchanted, enchantText, isKitEnchant } from "../enchants.ts";
import { costOf } from "../price-worth.ts";
import { moneyWhenShort } from "../prices.ts";
import { MAX_CHARACTER_LEVEL } from "../route.ts";
import { isOwnedSource } from "../sources.ts";
import { selectedPlayer, state } from "../state.ts";
import type { BuyDetails, Candidate, Character, SlotDefinition, Snapshot, UpgradeOptions } from "../types.ts";
import { enchantLineText, materialsText } from "./enchant-line.ts";
import { lacksEnchant, optionParts } from "./gear-plan.ts";
import { isAwaitingFirstRead } from "./missing-data.ts";
import { sourceText } from "./source-line.ts";
import type { Tooltip } from "./tooltip.ts";
import { comparisonTooltip, gainView, missingReputationText, setBreakText, weaponTrainingText } from "./upgrade-card.ts";
import type { GainView } from "./upgrade-card.ts";
import { goldShortText, upgradeOptionPickView } from "./upgrade-option.ts";
import type { PickButton } from "./upgrade-option.ts";

export type BuyCandidate = Candidate & { buy: BuyDetails };

interface BuyListEntry {
  key: string;
  anchor: string | undefined;
  slotDefinition: SlotDefinition;
  candidate: BuyCandidate;
}

interface BuyLevel {
  level: number;
  title: string;
  entries: BuyListEntry[];
}

interface BuyListView {
  character: Character;
  snapshot: Snapshot;
  levels: BuyLevel[];
  isEmpty: boolean;
  needsMailing: boolean;
}

interface BuyCostView {
  text: string;
  copper: number | null;
  enchantCopper: number | null;
  materials: string | undefined;
  goldShortText: string;
}

interface BuyNotes {
  requirements: string[];
  setBreak: string;
}

interface BuyRowView {
  tooltip: Tooltip;
  lines: string[];
  wear: string;
  cost: BuyCostView;
  gain: GainView;
  notes: BuyNotes | null;
  notInterestedLabel: string;
}

interface BuyRowPickView {
  rowClass: string;
  picked: boolean;
  button: PickButton | null;
}

function isBuyCandidate(candidate: Candidate): candidate is BuyCandidate {
  return candidate.buy !== undefined;
}

function anchorOf(part: UpgradeOptions): string | undefined {
  if (state.upgradesBySlot[part.slotDefinition.key] !== part) {
    return undefined;
  }
  return "upgrade-" + part.slotDefinition.key;
}

function buyEntries(part: UpgradeOptions): BuyListEntry[] {
  if (!isBuyCandidate(part.best)) {
    return [];
  }
  return [{ key: part.slotDefinition.key + ":" + part.best.availableLevel, anchor: anchorOf(part), slotDefinition: part.slotDefinition, candidate: part.best }];
}

function levelTitle(level: number, snapshot: Snapshot): string {
  if (level <= snapshot.level) {
    return "Now";
  }
  return "Wait for level " + level;
}

function byLevel(entries: BuyListEntry[], snapshot: Snapshot): BuyLevel[] {
  const levels: BuyLevel[] = [];
  for (const entry of entries) {
    const level = entry.candidate.availableLevel;
    let group = levels.find(function isSameLevel(known) {
      return known.level === level;
    });
    if (group === undefined) {
      group = { level: level, title: levelTitle(level, snapshot), entries: [] };
      levels.push(group);
    }
    group.entries.push(entry);
  }
  return levels;
}

function isMailedToEnchanter(entry: BuyListEntry): boolean {
  const enchant = entry.candidate.buy.enchant;
  return enchant !== null && enchant.maker.kind === "alt" && !isKitEnchant(enchant.enchantId);
}

export function buyListView(): BuyListView | null {
  const player = selectedPlayer();
  if (player === null) {
    return null;
  }
  const entries = state.upgradeOptions.flatMap(optionParts).flatMap(buyEntries);
  return {
    character: player.character,
    snapshot: player.snapshot,
    levels: byLevel(entries, player.snapshot),
    isEmpty: entries.length === 0 && !isAwaitingFirstRead(),
    needsMailing: entries.some(isMailedToEnchanter)
  };
}

function enchantLine(candidate: BuyCandidate): string {
  if (candidate.buy.enchant !== null) {
    return enchantLineText(candidate.buy.enchant);
  }
  if (candidate.item.enchantId) {
    return "Has " + enchantText(candidate.item.enchantId);
  }
  if (!canBeEnchanted(candidate.item)) {
    return "No enchant to buy or make for this slot";
  }
  return "";
}

function placeText(buy: BuyDetails): string {
  if (buy.worn) {
    return "You wear it";
  }
  if (buy.source === null) {
    return "";
  }
  return sourceText(buy.source);
}

function rowLines(candidate: BuyCandidate): string[] {
  return [enchantLine(candidate), placeText(candidate.buy)].filter(Boolean);
}

function wearStart(level: number, snapshot: Snapshot): string {
  if (level <= snapshot.level) {
    return "Now";
  }
  return String(level);
}

function wearText(candidate: BuyCandidate, snapshot: Snapshot): string {
  const start = wearStart(candidate.availableLevel, snapshot);
  const end = candidate.buy.replacedAt || MAX_CHARACTER_LEVEL;
  if (end <= Math.max(candidate.availableLevel, snapshot.level)) {
    return start;
  }
  return start + " to " + end;
}

function costText(buy: BuyDetails): string {
  if (buy.source !== null && isOwnedSource(buy.source)) {
    return "Yours";
  }
  if (buy.anySuffix) {
    return "from ";
  }
  return "";
}

function costView(buy: BuyDetails, snapshot: Snapshot): BuyCostView {
  let enchantCopper: number | null = null;
  let materials: string | undefined = undefined;
  if (buy.enchant !== null) {
    enchantCopper = buy.enchant.cost;
    materials = materialsText(buy.enchant) || undefined;
  }
  return {
    text: costText(buy),
    copper: buy.itemCost,
    enchantCopper: enchantCopper,
    materials: materials,
    goldShortText: goldShortText(moneyWhenShort(costOf(buy), snapshot.money))
  };
}

function rowNotes(candidate: BuyCandidate, character: Character, snapshot: Snapshot, slotDefinition: SlotDefinition): BuyNotes | null {
  if (candidate.buy.worn) {
    return null;
  }
  const requirements = [missingReputationText(candidate.item, snapshot, null), weaponTrainingText(candidate.item, snapshot)].filter(Boolean);
  const setBreak = setBreakText(candidate.item, slotDefinition, snapshot, character);
  if (requirements.length === 0 && setBreak === "") {
    return null;
  }
  return { requirements: requirements, setBreak: setBreak };
}

export function buyRowView(candidate: BuyCandidate, character: Character, snapshot: Snapshot, slotDefinition: SlotDefinition): BuyRowView {
  return {
    tooltip: comparisonTooltip(slotDefinition, snapshot, character, candidate),
    lines: rowLines(candidate),
    wear: wearText(candidate, snapshot),
    cost: costView(candidate.buy, snapshot),
    gain: gainView(candidate, character, slotDefinition),
    notes: rowNotes(candidate, character, snapshot, slotDefinition),
    notInterestedLabel: "Not interested in " + candidate.item.name
  };
}

export function buyRowPickView(candidate: BuyCandidate, character: Character, slotKey: string): BuyRowPickView {
  if (candidate.buy.worn) {
    return { rowClass: "upgrade-option buy-row is-worn", picked: false, button: null };
  }
  if (lacksEnchant(character, slotKey, candidate)) {
    return { rowClass: "upgrade-option buy-row", picked: false, button: { icon: "plus", label: "Add the enchant for " + candidate.item.name + " to your plan" } };
  }
  const option = upgradeOptionPickView("best", candidate.item, character, slotKey);
  return { rowClass: option.rowClass + " buy-row", picked: option.picked, button: option.button };
}
