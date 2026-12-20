import type { CraftSource, ItemSource } from "../types.ts";
import type { PlanEntry } from "./gear-plan.ts";

interface EntryQuest {
  questId: number;
  name: string;
}

interface PlanEntryView {
  classes: string;
  slotText: string;
  removeLabel: string;
  quest: EntryQuest | null;
  sourceLine: ItemSource | null;
  priceLabel: string;
  price: number | null;
  unknownText: string;
}

function entryQuest(entry: PlanEntry): EntryQuest | null {
  const source = entry.source;
  if (entry.kind !== "quest" || source === null || source.questId === undefined) {
    return null;
  }
  return { questId: source.questId as number, name: String(source.quest) };
}

const NAMED_PATTERN_WAYS = ["held", "vendor", "auction", "favor", "quest"];

function namesPattern(source: ItemSource | null): boolean {
  const learning = (source as CraftSource | null)?.learning;
  return learning !== undefined && NAMED_PATTERN_WAYS.indexOf(learning.way) !== -1;
}

function entrySourceLine(entry: PlanEntry): ItemSource | null {
  if (entry.kind === "owned" || entry.kind === "drop" || entry.kind === "vendor") {
    return entry.source;
  }
  if (entry.kind === "craft" && namesPattern(entry.source)) {
    return entry.source;
  }
  return null;
}

function entryPriceLabel(entry: PlanEntry): string {
  if (entry.kind === "auction") {
    return "Auction house: ";
  }
  if (entry.kind === "craft") {
    return "Craft it, about ";
  }
  if (entry.kind === "vendor") {
    return "Price: ";
  }
  return "";
}

function shownPrice(entry: PlanEntry): number | null {
  if (entry.kind === "quest") {
    return null;
  }
  return entry.price;
}

function entryUnknownText(entry: PlanEntry): string {
  if (entry.kind === "craft" && entry.price === null) {
    return "Craft it (material prices unknown)";
  }
  if (entry.kind === "unknown") {
    return "No known way to get it right now";
  }
  return "";
}

function planEntryClassName(entry: PlanEntry): string {
  if (entry.offPathNote) {
    return "plan-entry plan-entry-off-path";
  }
  return "plan-entry";
}

export function planEntryView(entry: PlanEntry): PlanEntryView {
  return {
    classes: planEntryClassName(entry),
    slotText: " · " + entry.slotLabel,
    removeLabel: "Remove " + entry.item.name + " from your plan",
    quest: entryQuest(entry),
    sourceLine: entrySourceLine(entry),
    priceLabel: entryPriceLabel(entry),
    price: shownPrice(entry),
    unknownText: entryUnknownText(entry)
  };
}
