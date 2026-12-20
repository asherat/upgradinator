import "../legacy.ts";
import { craftingItem, isBindOnPickup, recipesByItem } from "../crafting-plan.ts";
import { formatMoney, qualityClass } from "../prices.ts";
import { recipeLevels } from "../profession-recipes.ts";
import { itemById } from "../sources.ts";
import type { Item } from "../types.ts";
import { hasItemData, itemData } from "./item-data.ts";
import { statLabel } from "./tooltip.ts";
import type { Tooltip, TooltipLine } from "./tooltip.ts";

const HAND_LABELS: Record<string, string> = { TWOHWEAPON: "Two-hand", WEAPON: "One-hand", HOLDABLE: "Held in off hand" };
const BINDING_TEXTS: Record<string, string> = { ON_EQUIP: "Binds when equipped", ON_ACQUIRE: "Binds when picked up" };
const VENDOR_SELL_PRICE = 0;

function gearItem(itemId: number): Item | null {
  if (!hasItemData()) {
    return null;
  }
  return itemById(itemId);
}

function slotLabel(item: Item): string {
  if (HAND_LABELS[item.slot]) {
    return HAND_LABELS[item.slot];
  }
  for (const slot of window.GAME_RULES.equipmentSlots) {
    if (slot.itemSlots.indexOf(item.slot) !== -1) {
      return slot.label;
    }
  }
  return item.slot.charAt(0) + item.slot.slice(1).toLowerCase();
}

function subtitleOf(item: Item): string {
  if (item.itemSubclass && item.itemSubclass !== "Miscellaneous") {
    return slotLabel(item) + " · " + item.itemSubclass;
  }
  return slotLabel(item);
}

function line(text: string, className: string): TooltipLine {
  return { className: className, text: text };
}

function weaponLines(item: Item): TooltipLine[] {
  if (!item.weapon) {
    return [];
  }
  const lines: TooltipLine[] = [];
  if (item.weapon.minimumDamage !== undefined && item.weapon.maximumDamage !== undefined && item.weapon.speed !== undefined) {
    lines.push(line(item.weapon.minimumDamage + " - " + item.weapon.maximumDamage + " Damage · Speed " + item.weapon.speed.toFixed(2), ""));
  }
  lines.push(line("(" + item.weapon.damagePerSecond.toFixed(1) + " damage per second)", ""));
  return lines;
}

function gearLines(item: Item): TooltipLine[] {
  const lines: TooltipLine[] = [];
  if (item.binding && BINDING_TEXTS[item.binding]) {
    lines.push(line(BINDING_TEXTS[item.binding], ""));
  }
  lines.push(...weaponLines(item));
  if (item.armor) {
    lines.push(line(item.armor + " Armor", ""));
  }
  for (const statKey of Object.keys(item.stats || {})) {
    lines.push(line("+" + item.stats[statKey] + " " + statLabel(statKey), ""));
  }
  for (const effect of item.effects || []) {
    lines.push(line(effect, "tooltip-effect"));
  }
  if (item.requiredLevel) {
    lines.push(line("Requires level " + item.requiredLevel, "tooltip-irrelevant"));
  }
  return lines;
}

function craftLines(itemId: number): TooltipLine[] {
  const lines: TooltipLine[] = [];
  if (isBindOnPickup(itemId)) {
    lines.push(line("Binds when picked up", ""));
  }
  const facts = (window.FOREVER_CRAFT_PRODUCTS || {})[itemId];
  if (facts && facts[VENDOR_SELL_PRICE] > 0) {
    lines.push(line("Sells to a vendor for " + formatMoney(facts[VENDOR_SELL_PRICE]), "tooltip-irrelevant"));
  }
  return lines;
}

function skillLines(itemId: number): TooltipLine[] {
  const lowest: Record<string, number> = {};
  for (const recipe of recipesByItem().get(itemId) || []) {
    const levels = recipeLevels(recipe.id);
    if (levels !== null && (lowest[recipe.profession] === undefined || levels[0] < lowest[recipe.profession])) {
      lowest[recipe.profession] = levels[0];
    }
  }
  return Object.keys(lowest).map(function skillLine(profession) {
    return line(profession + " " + Math.max(1, lowest[profession]), "tooltip-irrelevant");
  });
}

export function craftedItemTooltip(itemId: number): Tooltip {
  const state = itemData.state;
  const crafted = craftingItem(itemId);
  const gear = gearItem(itemId);
  if (gear !== null) {
    return { title: gear.name, titleClass: qualityClass(gear.quality), subtitle: subtitleOf(gear), lines: gearLines(gear).concat(skillLines(itemId)) };
  }
  let lines = craftLines(itemId);
  if (state === "loading" || state === "idle") {
    lines = [line("Loading its stats…", "tooltip-irrelevant")];
  }
  return { title: crafted.name, titleClass: qualityClass(crafted.quality), subtitle: "", lines: lines.concat(skillLines(itemId)) };
}
