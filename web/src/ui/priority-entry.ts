import type { Candidate, Item, SlotDefinition, Snapshot } from "../types.ts";
import type { OptionKind } from "./upgrade-card.ts";
import type { PairedUpgradeRow, SlotUpgradeRow, UpgradeRow } from "./upgrade-rows.ts";

interface PriorityOptionView {
  key: string;
  kind: OptionKind;
  candidate: Candidate;
}

interface PriorityPartView {
  slotDefinition: SlotDefinition;
  anchor: string;
  equipped: Item | null;
  emptyText: string;
  options: PriorityOptionView[];
}

interface PriorityGroupView {
  label: string | undefined;
  parts: PriorityPartView[];
}

interface PriorityEntryView {
  group: PriorityGroupView | null;
  single: PriorityPartView | null;
}

function isGroup(options: UpgradeRow): options is PairedUpgradeRow {
  return "group" in options;
}

function optionView(kind: OptionKind, candidate: Candidate): PriorityOptionView {
  return { key: kind, kind: kind, candidate: candidate };
}

function offPathView(candidate: Candidate): PriorityOptionView {
  return { key: "offPath-" + candidate.item.id, kind: "offPath", candidate: candidate };
}

function optionViews(part: SlotUpgradeRow): PriorityOptionView[] {
  const views: PriorityOptionView[] = [];
  if (part.best !== null) {
    views.push(optionView("best", part.best));
  }
  if (part.quicker !== null) {
    views.push(optionView("quicker", part.quicker));
  }
  if (part.onTheWay !== null) {
    views.push(optionView("onTheWay", part.onTheWay));
  }
  return views.concat(part.offPath.map(offPathView));
}

function priorityPartView(part: SlotUpgradeRow, snapshot: Snapshot): PriorityPartView {
  const equipped = snapshot.equipment[part.slotDefinition.key];
  return {
    slotDefinition: part.slotDefinition,
    anchor: "upgrade-" + part.slotDefinition.key,
    equipped: equipped || null,
    emptyText: "Fill your empty " + part.slotDefinition.label.toLowerCase() + " slot",
    options: optionViews(part)
  };
}

export function priorityEntryView(options: UpgradeRow, snapshot: Snapshot): PriorityEntryView {
  if (!isGroup(options)) {
    return { group: null, single: priorityPartView(options, snapshot) };
  }
  return {
    group: {
      label: options.slotDefinition.groupLabel,
      parts: options.parts.map(function partOfGroup(part) {
        return priorityPartView(part, snapshot);
      })
    },
    single: null
  };
}
