import "../legacy.ts";
import { canBeEnchanted } from "../enchants.ts";
import { ownedSources } from "../owned-gear.ts";
import { moneyWhenShort } from "../prices.ts";
import { MAX_CHARACTER_LEVEL } from "../route.ts";
import { selectedPlayer, state } from "../state.ts";
import type { BuyDetails, Candidate, Character, EnchantChoice, Item, SlotDefinition, Snapshot, UpgradeOptions } from "../types.ts";
import { enchantLineText, materialsText } from "./enchant-line.ts";
import { optionParts } from "./gear-plan.ts";
import { isAwaitingFirstRead } from "./missing-data.ts";
import type { Tooltip } from "./tooltip.ts";
import { comparisonTooltip, describeSource, gainView, missingReputationText, setBreakText, weaponTrainingText } from "./upgrade-card.ts";
import type { GainView } from "./upgrade-card.ts";
import { goldShortText, upgradeOptionPickView } from "./upgrade-option.ts";
import type { PickButton } from "./upgrade-option.ts";

export type BuyCandidate = Candidate & { buy: BuyDetails };

interface BuyListEntry {
  key: string;
  anchor: string;
  slotDefinition: SlotDefinition;
  candidate: BuyCandidate;
}

interface BuyListView {
  character: Character;
  snapshot: Snapshot;
  entries: BuyListEntry[];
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

function buyEntries(part: UpgradeOptions): BuyListEntry[] {
  if (!isBuyCandidate(part.best)) {
    return [];
  }
  const slotKey = part.slotDefinition.key;
  return [{ key: slotKey, anchor: "upgrade-" + slotKey, slotDefinition: part.slotDefinition, candidate: part.best }];
}

function isKitEnchant(enchantId: number): boolean {
  return Object.values(window.FOREVER_ENCHANTS?.items || {}).some(function givesIt(kit) {
    return kit[0] === enchantId;
  });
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
    entries: entries,
    isEmpty: entries.length === 0 && !isAwaitingFirstRead(),
    needsMailing: entries.some(isMailedToEnchanter)
  };
}

function enchantText(item: Item, enchant: EnchantChoice | null): string {
  if (enchant !== null) {
    return enchantLineText(enchant);
  }
  if (!canBeEnchanted(item)) {
    return "No enchant for this slot";
  }
  return "";
}

function isHeld(buy: BuyDetails): boolean {
  return buy.itemCost === null && !buy.worn;
}

function placeText(candidate: BuyCandidate, character: Character, snapshot: Snapshot): string {
  if (candidate.buy.worn) {
    return "You wear it";
  }
  if (!isHeld(candidate.buy)) {
    return "";
  }
  return ownedSources(candidate.item, snapshot, character, state).slice(0, 1).map(describeSource).join();
}

function rowLines(candidate: BuyCandidate, character: Character, snapshot: Snapshot): string[] {
  return [enchantText(candidate.item, candidate.buy.enchant), placeText(candidate, character, snapshot)].filter(Boolean);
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
  if (isHeld(buy)) {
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
    goldShortText: goldShortText(moneyWhenShort((buy.itemCost || 0) + (enchantCopper || 0), snapshot.money))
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
    lines: rowLines(candidate, character, snapshot),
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
  const option = upgradeOptionPickView("best", candidate.item, character, slotKey);
  return { rowClass: option.rowClass + " buy-row", picked: option.picked, button: option.button };
}
