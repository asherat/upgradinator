import "../legacy.ts";
import { activeSpec, specPreset } from "../scoring.ts";
import { firstCraftSource } from "../craft-access.ts";
import { questLogQuests } from "../quest-access.ts";
import { questMaterialsPrice } from "../source-costs.ts";
import { isOwnedSource, skippableDungeons, unskippedSources } from "../sources.ts";
import { formatMoney } from "../prices.ts";
import { state } from "../state.ts";
import type { Candidate, Character, Item, ItemSource, SlotDefinition, Snapshot } from "../types.ts";
import type { IconName } from "./icons.ts";
import { isPicked } from "./gear-plan.ts";
import { skipDungeon } from "./not-interested.ts";
import { auctionOnlyText, comparisonTooltip, gainView, goldShortOf, missingReputationText, offPathProblem, optionSubtitle, patternReputationText, reachProblemText, routeBadge, rowPrices, setBreakText, weaponTrainingText } from "./upgrade-card.ts";
import type { GainView, OptionKind, RowPrice } from "./upgrade-card.ts";
import type { Tooltip } from "./tooltip.ts";
import { freeSourceOnPath, isCountedDungeon, sourceOnPath } from "../upgrades.ts";
import type { ReachProblem } from "../upgrades.ts";

const MAX_SOURCES_SHOWN = 2;

interface KindPill {
  icon: IconName;
  text: string;
  title: string;
}

const KIND_PILLS: Record<OptionKind, KindPill | null> = {
  best: null,
  quicker: { icon: "quicker", text: "Quicker", title: "A smaller gain that's easier to get" },
  onTheWay: { icon: "onTheWay", text: "On your way", title: "Free, from a quest or drop on your leveling path" },
  offPath: null
};

interface SourceRow {
  key: number;
  source: ItemSource;
}

export interface PickButton {
  icon: IconName;
  label: string;
}

interface DungeonSkipper {
  name: string;
  label: string;
  skip: () => void;
}

interface RouteBadge {
  className: string;
  text: string;
}

interface OptionNotes {
  offPath: string;
  reputation: string;
  training: string;
  setBreak: string;
  badge: RouteBadge | null;
}

interface UpgradeOptionView {
  item: Item;
  pill: KindPill | null;
  subtitle: string;
  suffixName: string;
  tooltip: Tooltip;
  auctionOnly: string;
  shownSources: SourceRow[];
  prices: RowPrice[];
  goldShortText: string;
  gain: GainView;
  isOffPath: boolean;
  notInterestedLabel: string;
  skippers: DungeonSkipper[];
  notes: OptionNotes | null;
}

interface UpgradeOptionPickView {
  rowClass: string;
  picked: boolean;
  button: PickButton;
}

function optionReachProblem(kind: OptionKind, item: Item, snapshot: Snapshot, character: Character): ReachProblem | null {
  if (kind !== "offPath") {
    return null;
  }
  return offPathProblem(item, snapshot, character);
}

function suffixNameOf(item: Item): string {
  if (!item.suffix) {
    return "";
  }
  return item.suffix.name;
}

function sourceRow(source: ItemSource, index: number): SourceRow {
  return { key: index, source: source };
}

function shownSourceRows(sources: ItemSource[]): SourceRow[] {
  return sources.slice(0, MAX_SOURCES_SHOWN).map(sourceRow);
}

function countedFirst(sources: ItemSource[], item: Item, snapshot: Snapshot, character: Character): ItemSource[] {
  if (sources.length < 2) {
    return sources;
  }
  const carried = questLogQuests(sources, snapshot);
  const freeOnPath = freeSourceOnPath(item, snapshot, character, state);
  const onPath = sourceOnPath(item, snapshot, character, state);
  function rankOf(source: ItemSource): number {
    if (isOwnedSource(source)) {
      return 0;
    }
    if (freeOnPath !== null && freeOnPath.source === source) {
      return 1;
    }
    if (carried.indexOf(source) !== -1) {
      return 2;
    }
    if (onPath !== null && onPath.source === source) {
      return 3;
    }
    return 4;
  }
  return sources.slice().sort(function byRank(first, second) {
    return rankOf(first) - rankOf(second);
  });
}

function vendorPrices(sources: ItemSource[]): RowPrice[] {
  const prices = sources.filter(function isSoldForGold(source) {
    return source.type === "vendor" && Number(source.price) > 0;
  }).map(function priceOf(source) {
    return source.price as number;
  });
  if (prices.length === 0) {
    return [];
  }
  return [{ key: "vendor", label: "Vendor", copper: Math.min(...prices), note: "", title: "What the vendor asks" }];
}

function optionPrices(candidate: Candidate, sources: ItemSource[], snapshot: Snapshot, character: Character): RowPrice[] {
  return vendorPrices(sources).concat(rowPrices(candidate.item, firstCraftSource(sources), snapshot, candidate.gain, specPreset(activeSpec(character, snapshot)).unit, questMaterialsPrice(candidate.item, snapshot, character, state)));
}

export function goldShortText(money: number | null): string {
  if (money === null) {
    return "";
  }
  return "More than the " + formatMoney(money) + " you have";
}

function optionRowClass(kind: OptionKind, picked: boolean): string {
  if (kind === "offPath") {
    return "upgrade-option is-off-path";
  }
  if (picked) {
    return "upgrade-option is-picked";
  }
  return "upgrade-option";
}

function optionPickButton(kind: OptionKind, picked: boolean, item: Item): PickButton {
  if (kind === "offPath") {
    return { icon: "remove", label: "Remove " + item.name + " from your plan" };
  }
  if (picked) {
    return { icon: "check", label: item.name + " is in your plan" };
  }
  return { icon: "plus", label: "Add " + item.name + " to your plan" };
}

function skipperFor(dungeonName: string): DungeonSkipper {
  return {
    name: dungeonName,
    label: "Skip " + dungeonName,
    skip: function skipThisDungeon() {
      skipDungeon(dungeonName);
    }
  };
}

function optionDungeonSkippers(item: Item, snapshot: Snapshot, character: Character): DungeonSkipper[] {
  return skippableDungeons(item, snapshot, character, state).filter(function countsHere(dungeonName) {
    return isCountedDungeon(dungeonName, snapshot, character);
  }).map(skipperFor);
}

function placeBadge(candidate: Candidate, sources: ItemSource[], snapshot: Snapshot): RouteBadge | null {
  if (sources.some(isOwnedSource)) {
    return null;
  }
  return routeBadge(candidate, snapshot.factionType);
}

function optionNotes(kind: OptionKind, candidate: Candidate, snapshot: Snapshot, character: Character, slotDefinition: SlotDefinition, sources: ItemSource[]): OptionNotes | null {
  const problem = optionReachProblem(kind, candidate.item, snapshot, character);
  const offPath = reachProblemText(problem, candidate.item, snapshot, character);
  const reputation = missingReputationText(candidate.item, snapshot, problem) || patternReputationText(firstCraftSource(sources), snapshot);
  const training = weaponTrainingText(candidate.item, snapshot);
  const setBreak = setBreakText(candidate.item, slotDefinition, snapshot, character);
  const badge = placeBadge(candidate, sources, snapshot);
  if (!offPath && !reputation && !training && !setBreak && !badge) {
    return null;
  }
  return { offPath: offPath, reputation: reputation, training: training, setBreak: setBreak, badge: badge };
}

export function upgradeOptionView(kind: OptionKind, candidate: Candidate, character: Character, snapshot: Snapshot, slotDefinition: SlotDefinition): UpgradeOptionView {
  const item = candidate.item;
  const sources = unskippedSources(item, snapshot, character, state);
  return {
    item: item,
    pill: KIND_PILLS[kind],
    subtitle: optionSubtitle(candidate, snapshot),
    suffixName: suffixNameOf(item),
    tooltip: comparisonTooltip(slotDefinition, snapshot, character, candidate),
    auctionOnly: auctionOnlyText(item, snapshot, character),
    shownSources: shownSourceRows(countedFirst(sources, item, snapshot, character)),
    prices: optionPrices(candidate, sources, snapshot, character),
    goldShortText: goldShortText(goldShortOf(item, snapshot, character)),
    gain: gainView(candidate, character, slotDefinition),
    isOffPath: kind === "offPath",
    notInterestedLabel: "Not interested in " + item.name,
    skippers: optionDungeonSkippers(item, snapshot, character),
    notes: optionNotes(kind, candidate, snapshot, character, slotDefinition, sources)
  };
}

export function upgradeOptionPickView(kind: OptionKind, item: Item, character: Character, slotKey: string): UpgradeOptionPickView {
  const picked = isPicked(character, slotKey, item);
  return { rowClass: optionRowClass(kind, picked), picked: picked, button: optionPickButton(kind, picked, item) };
}
