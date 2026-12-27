import "./legacy.ts";
import { dungeonZoneIn } from "./dungeon-places.ts";
import { isAuctionPreferred, unitCost } from "./prices.ts";
import { activeRouteLegs, dungeonOfSource, routeLegs } from "./route.ts";
import { firstCraftSource, isCraftSource } from "./craft-access.ts";
import { ownedVariants } from "./enchants.ts";
import { itemById } from "./item-catalog.ts";
import { isSamePick } from "./plan-pruning.ts";
import { questLogQuests } from "./quest-access.ts";
import { isFreeSource, sourceCost } from "./source-costs.ts";
import { isBuyableOnAuctionHouse, obtainableSources, questsThenDrops, withAnySuffix } from "./sources.ts";
import type { Character, FolderData, Item, ItemSource, PlanPick, RouteLeg, Snapshot } from "./types.ts";
import { countsOnlyPathSources, freeSourceOnPath, ownClassQuests, sourceOnPath } from "./upgrades.ts";
import type { PathSource } from "./upgrades.ts";

export type PlanKind = "owned" | "quest" | "drop" | "vendor" | "craft" | "auction" | "unknown";

export interface Placement {
  key: string;
  title: string;
  order: number;
  sortName: string;
  kind: PlanKind;
  source: ItemSource | null;
}

const OWNED_ORDER = -1;
const BUY_ORDER = 0;
const CRAFT_ORDER = 1;
const ROUTE_ORDER = 1000;
const ELSEWHERE_ORDER = 2000;
const OTHER_ORDER = 4000;
const DUNGEON_AFTER_ZONE = 0.5;

function routeLegIndex(character: Character, snapshot: Snapshot, leg: RouteLeg): number {
  const legs = routeLegs(character, snapshot);
  for (let index = 0; index < legs.length; index += 1) {
    if (legs[index].zone === leg.zone && legs[index].fromLevel === leg.fromLevel) {
      return index;
    }
  }
  return 0;
}

function firstOfType(sources: ItemSource[], type: string): ItemSource | null {
  for (const source of sources) {
    if (source.type === type) {
      return source;
    }
  }
  return null;
}

function pathPlacement(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): Placement | null {
  return placementOnPath(freeSourceOnPath(item, snapshot, character, folder), snapshot, character, folder);
}

function paidPathPlacement(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): Placement | null {
  return placementOnPath(sourceOnPath(item, snapshot, character, folder), snapshot, character, folder);
}

function placementOnPath(onPath: PathSource | null, snapshot: Snapshot, character: Character, folder: FolderData): Placement | null {
  if (onPath === null) {
    return null;
  }
  if (onPath.leg.anywhere) {
    return dungeonPlacement(String(onPath.leg.zone), onPath.source, snapshot, character, folder);
  }
  return legPlacement(onPath.leg, character, snapshot, onPath.source);
}

function legPlacement(leg: RouteLeg, character: Character, snapshot: Snapshot, source: ItemSource): Placement {
  return {
    key: "route:" + leg.zone + ":" + leg.fromLevel,
    title: leg.zone + " (" + leg.fromLevel + "–" + leg.toLevel + ")",
    order: ROUTE_ORDER + routeLegIndex(character, snapshot, leg),
    sortName: leg.zone as string,
    kind: source.type as PlanKind,
    source: source
  };
}

function zonePlacement(zoneName: string, source: ItemSource, snapshot: Snapshot, character: Character): Placement {
  const leg = routeLegOfZone(character, snapshot, zoneName);
  if (leg !== null) {
    return legPlacement(leg, character, snapshot, source);
  }
  return { key: "place:" + zoneName, title: zoneName, order: ELSEWHERE_ORDER, sortName: zoneName, kind: source.type as PlanKind, source: source };
}

function vendorOrCraftPlacement(source: ItemSource, snapshot: Snapshot, character: Character): Placement {
  if (source.type === "craft") {
    return { key: "craft", title: "Craft", order: CRAFT_ORDER, sortName: "Craft", kind: "craft", source: source };
  }
  return zonePlacement(source.zone as string, source, snapshot, character);
}

function routeLegOfZone(character: Character, snapshot: Snapshot, zoneName: string): RouteLeg | null {
  for (const leg of activeRouteLegs(character, snapshot)) {
    if (leg.zone === zoneName) {
      return leg;
    }
  }
  return null;
}

function dungeonPlacement(dungeonName: string, source: ItemSource, snapshot: Snapshot, character: Character, folder: FolderData): Placement {
  const dungeonLeg = routeLegOfZone(character, snapshot, dungeonName);
  if (dungeonLeg !== null) {
    return legPlacement(dungeonLeg, character, snapshot, source);
  }
  const zoneName = dungeonZoneIn(folder.questie, dungeonName);
  const key = "dungeon:" + dungeonName;
  if (zoneName === null) {
    return { key: key, title: dungeonName + " (dungeon)", order: ELSEWHERE_ORDER, sortName: dungeonName, kind: source.type as PlanKind, source: source };
  }
  const title = dungeonName + " (dungeon in " + zoneName + ")";
  const leg = routeLegOfZone(character, snapshot, zoneName);
  if (leg === null) {
    return { key: key, title: title, order: ELSEWHERE_ORDER, sortName: zoneName + " ~" + dungeonName, kind: source.type as PlanKind, source: source };
  }
  return { key: key, title: title, order: ROUTE_ORDER + routeLegIndex(character, snapshot, leg) + DUNGEON_AFTER_ZONE, sortName: title, kind: source.type as PlanKind, source: source };
}

function questOrDropPlacement(sources: ItemSource[], snapshot: Snapshot, character: Character, folder: FolderData): Placement | null {
  const source = questsThenDrops(sources)[0];
  if (source === undefined || !source.zone) {
    return null;
  }
  const dungeon = dungeonOfSource(source);
  if (dungeon !== null) {
    return dungeonPlacement(dungeon.name, source, snapshot, character, folder);
  }
  return zonePlacement(source.zone, source, snapshot, character);
}

function isAuctionHouseMuchCheaper(item: Item, otherWay: ItemSource, snapshot: Snapshot, character: Character, folder: FolderData): boolean {
  if (!isBuyableOnAuctionHouse(item, character, folder)) {
    return false;
  }
  const otherPrice = sourceCost(otherWay, snapshot, folder);
  const auctionPrice = unitCost(folder.tsm, item.id);
  return otherPrice !== null && auctionPrice !== null && isAuctionPreferred(otherPrice, auctionPrice);
}

function auctionPlacement(): Placement {
  return { key: "buy", title: "Buy on the auction house", order: BUY_ORDER, sortName: "Buy", kind: "auction", source: null };
}

function ownedSourceOf(pick: PlanPick, sources: ItemSource[], snapshot: Snapshot, character: Character, folder: FolderData): ItemSource | null {
  const owned = firstOfType(sources, "owned");
  const item = itemById(pick.itemId);
  if (owned === null || item === null || !pick.suffixName) {
    return owned;
  }
  const copies = ownedVariants(item, snapshot, character, folder);
  if (copies.length === 0) {
    return owned;
  }
  const picked = copies.find(function isPicked(copy) {
    return isSamePick(pick, copy.item);
  });
  if (picked === undefined) {
    return null;
  }
  return picked.source;
}

function givesWhatYouBuy(source: ItemSource, pick: PlanPick, snapshot: Snapshot, folder: FolderData): boolean {
  if (isCraftSource(source)) {
    return !pick.suffixName && sourceCost(source, snapshot, folder) !== null;
  }
  return source.type === "vendor";
}

function boughtPlacement(pick: PlanPick, item: Item, sources: ItemSource[], snapshot: Snapshot, character: Character, folder: FolderData): Placement | null {
  if (!pick.toBuy || !isBuyableOnAuctionHouse(item, character, folder)) {
    return null;
  }
  const otherWays = sources.filter(function isOtherWay(source) {
    return givesWhatYouBuy(source, pick, snapshot, folder);
  });
  return otherWayPlacement(item, otherWays, snapshot, character, folder);
}

export function placement(pick: PlanPick, pickedItem: Item, snapshot: Snapshot, character: Character, folder: FolderData): Placement {
  const item = withAnySuffix(pickedItem);
  const sources = obtainableSources(item, snapshot, character, folder);
  const owned = ownedSourceOf(pick, sources, snapshot, character, folder);
  if (owned !== null) {
    return { key: "owned", title: "You have it", order: OWNED_ORDER, sortName: "Owned", kind: "owned", source: owned };
  }
  return boughtPlacement(pick, item, sources, snapshot, character, folder) || usualPlacement(item, sources, snapshot, character, folder);
}

function usualPlacement(item: Item, sources: ItemSource[], snapshot: Snapshot, character: Character, folder: FolderData): Placement {
  const ordered = questLogFirst(sources, snapshot);
  if (countsOnlyPathSources(character)) {
    return pathPlacement(item, snapshot, character, folder) || questLogPlacement(sources, snapshot, character, folder) || otherWayPlacement(item, sources, snapshot, character, folder) || classQuestPlacement(sources, snapshot, character) || paidPathPlacement(item, snapshot, character, folder) || questOrDropPlacement(ordered, snapshot, character, folder) || otherPlacement(ordered);
  }
  return questOrDropPlacement(freeSources(ordered, snapshot, folder), snapshot, character, folder) || otherWayPlacement(item, sources, snapshot, character, folder) || questOrDropPlacement(ordered, snapshot, character, folder) || otherPlacement(ordered);
}

function questLogFirst(sources: ItemSource[], snapshot: Snapshot): ItemSource[] {
  const carried = questLogQuests(sources, snapshot);
  return carried.concat(sources.filter(function isNotCarried(source) {
    return carried.indexOf(source) === -1;
  }));
}

function questLogPlacement(sources: ItemSource[], snapshot: Snapshot, character: Character, folder: FolderData): Placement | null {
  return questOrDropPlacement(freeSources(questLogQuests(sources, snapshot), snapshot, folder), snapshot, character, folder);
}

function freeSources(sources: ItemSource[], snapshot: Snapshot, folder: FolderData): ItemSource[] {
  return sources.filter(function isFree(source) {
    return isFreeSource(source, snapshot, folder);
  });
}

function classQuestPlacement(sources: ItemSource[], snapshot: Snapshot, character: Character): Placement | null {
  const quest = ownClassQuests(sources, snapshot, character)[0];
  if (quest === undefined) {
    return null;
  }
  return zonePlacement(String(quest.zone), quest, snapshot, character);
}

function otherWayPlacement(item: Item, sources: ItemSource[], snapshot: Snapshot, character: Character, folder: FolderData): Placement | null {
  const otherWay = firstOfType(sources, "vendor") || firstCraftSource(sources);
  if (otherWay !== null && !isAuctionHouseMuchCheaper(item, otherWay, snapshot, character, folder)) {
    return vendorOrCraftPlacement(otherWay, snapshot, character);
  }
  if (isBuyableOnAuctionHouse(item, character, folder)) {
    return auctionPlacement();
  }
  return null;
}

function otherPlacement(sources: ItemSource[]): Placement {
  const source = questsThenDrops(sources)[0];
  if (source === undefined) {
    return { key: "other", title: "Other", order: OTHER_ORDER, sortName: "Other", kind: "unknown", source: null };
  }
  return { key: "other", title: "Other", order: OTHER_ORDER, sortName: "Other", kind: source.type as PlanKind, source: source };
}

