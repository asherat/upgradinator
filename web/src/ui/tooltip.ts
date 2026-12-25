import "../legacy.ts";
import type { Item } from "../types.ts";

const UNTYPED = "Miscellaneous";

export interface TooltipLine {
  className: string;
  text: string;
  iconUrl?: string;
  name?: string;
  nameClass?: string;
}

export interface Tooltip {
  title: string;
  titleClass: string;
  subtitle: string;
  lines: TooltipLine[];
}

export function itemTypeText(item: Item): string {
  if (!item.itemSubclass || item.itemSubclass === UNTYPED) {
    return "";
  }
  return item.itemSubclass;
}

export function withItemType(slotLabel: string, item: Item): string {
  const itemType = itemTypeText(item);
  if (itemType === "") {
    return slotLabel;
  }
  return slotLabel + " · " + itemType;
}

export function statLabel(statKey: string): string {
  const label = window.GAME_RULES.statLabels[statKey];
  if (label) {
    return label;
  }
  const words = statKey.replace(/^BONUS_STAT_/, "").replace(/_DONE$/, "").toLowerCase().split("_").join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
