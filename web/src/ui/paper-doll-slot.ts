import "../legacy.ts";
import { itemOfPick } from "../plan-copies.ts";
import { plannedPicks } from "../plan-picks.ts";
import { mainHandSwing } from "../scoring.ts";
import type { Candidate, Character, Item, SlotDefinition, Snapshot, UpgradeOptions } from "../types.ts";
import { characterPlan, planOwner } from "./gear-plan.ts";
import { showsBuys } from "./gear-view.ts";
import { comparisonTooltip, itemTooltip, slotGainBadge } from "./upgrade-card.ts";
import { hasOffPathRow } from "./upgrade-rows.ts";
import type { Tooltip } from "./tooltip.ts";
import { selectedPlayer, state } from "../state.ts";

interface SlotUpgradeTooltip {
  label: string;
  tooltip: Tooltip;
}

interface PaperDollSlotView {
  classes: string;
  href: string | undefined;
  label: string;
  equipped: Item | null;
  ghost: Item | null;
  isPicked: boolean;
  badge: string;
  equippedTooltip: Tooltip;
  upgrade: SlotUpgradeTooltip | null;
}

function equippedSlotTooltip(slotDefinition: SlotDefinition, snapshot: Snapshot, equipped: Item | null): Tooltip {
  if (equipped === null) {
    return { title: slotDefinition.label, titleClass: "", subtitle: "Empty", lines: [] };
  }
  return itemTooltip(equipped, slotDefinition.label, mainHandSwing(snapshot));
}

function firstPickedItem(character: Character, snapshot: Snapshot, slotKey: string): Item | null {
  const picks = plannedPicks(characterPlan(character));
  const first = picks.find(function isInSlot(planned) {
    return planned.slotDefinition.key === slotKey;
  });
  if (first === undefined) {
    return null;
  }
  return itemOfPick(first, picks, planOwner(character, snapshot));
}

function bestLabel(best: Candidate): string {
  if (best.buy !== undefined && best.buy.worn) {
    return "Best enchant";
  }
  return "Best upgrade";
}

function slotUpgradeTooltip(slotDefinition: SlotDefinition, snapshot: Snapshot, character: Character, picked: Item | null, options: UpgradeOptions | null): SlotUpgradeTooltip | null {
  if (picked !== null) {
    return { label: "In your plan", tooltip: comparisonTooltip(slotDefinition, snapshot, character, { item: picked, availableLevel: 0, routeLeg: null, gain: 0 }) };
  }
  if (options !== null) {
    return { label: bestLabel(options.best), tooltip: comparisonTooltip(slotDefinition, snapshot, character, options.best) };
  }
  return null;
}

function slotGhostItem(equipped: Item | null, picked: Item | null, options: UpgradeOptions | null): Item | null {
  if (equipped !== null) {
    return null;
  }
  if (picked !== null) {
    return picked;
  }
  if (options !== null) {
    return options.best.item;
  }
  return null;
}

function slotBadgeText(options: UpgradeOptions | null, character: Character): string {
  if (options === null) {
    return "";
  }
  return slotGainBadge(options.best, character, options.slotDefinition);
}

function hasRow(slotDefinition: SlotDefinition, options: UpgradeOptions | null, picked: Item | null, character: Character, snapshot: Snapshot): boolean {
  if (options !== null) {
    return true;
  }
  return picked !== null && !showsBuys() && hasOffPathRow(slotDefinition, character, snapshot);
}

function slotHref(slotKey: string, isListed: boolean): string | undefined {
  if (!isListed) {
    return undefined;
  }
  return "#upgrade-" + slotKey;
}

function bestText(options: UpgradeOptions | null, badge: string): string {
  if (options === null || !badge) {
    return "";
  }
  return ". " + bestLabel(options.best) + " " + badge;
}

function slotAriaLabel(slotLabel: string, equipped: Item | null, best: string, picked: Item | null): string {
  let text = slotLabel + ": ";
  if (equipped === null) {
    text += "empty";
  } else {
    text += equipped.name;
  }
  text += best;
  if (picked !== null) {
    text += ". In your plan: " + picked.name;
  }
  return text;
}

export function paperDollSlotView(slotDefinition: SlotDefinition, snapshot: Snapshot, character: Character, options: UpgradeOptions | null): PaperDollSlotView {
  const equipped = snapshot.equipment[slotDefinition.key] || null;
  const picked = firstPickedItem(character, snapshot, slotDefinition.key);
  const badge = slotBadgeText(options, character);
  return {
    classes: "slot slot-" + slotDefinition.column,
    href: slotHref(slotDefinition.key, hasRow(slotDefinition, options, picked, character, snapshot)),
    label: slotAriaLabel(slotDefinition.label, equipped, bestText(options, badge), picked),
    equipped: equipped,
    ghost: slotGhostItem(equipped, picked, options),
    isPicked: picked !== null,
    badge: badge,
    equippedTooltip: equippedSlotTooltip(slotDefinition, snapshot, equipped),
    upgrade: slotUpgradeTooltip(slotDefinition, snapshot, character, picked, options)
  };
}

interface SlotColumnEntry {
  slotDefinition: SlotDefinition;
  options: UpgradeOptions | null;
}

interface SlotColumnView {
  character: Character;
  snapshot: Snapshot;
  slots: SlotColumnEntry[];
}

function slotOptions(slotDefinition: SlotDefinition): UpgradeOptions | null {
  const upgradesBySlot = (state.upgradesBySlot || {}) as Record<string, UpgradeOptions>;
  return upgradesBySlot[slotDefinition.key] || null;
}

export function slotColumnView(column: string): SlotColumnView | null {
  const player = selectedPlayer();
  if (player === null) {
    return null;
  }
  const slots: SlotColumnEntry[] = [];
  for (const slotDefinition of window.GAME_RULES.equipmentSlots) {
    if (slotDefinition.column === column) {
      slots.push({ slotDefinition: slotDefinition, options: slotOptions(slotDefinition) });
    }
  }
  return { character: player.character, snapshot: player.snapshot, slots: slots };
}
