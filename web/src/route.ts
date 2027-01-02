import "./legacy.ts";
import type { Character, DungeonGuideEntry, GuideDungeon, GuideZone, ItemSource, QuestSpawnSets, QuestSpawns, RouteLeg, SavedLeg, SavedRoute, Snapshot } from "./types.ts";
import { entriesFor, keyedCache } from "./keyed-cache.ts";

export const MAX_CHARACTER_LEVEL = 60;
export const LEVELS_PAST_LEG_END = 1;
const LATER_ZONE_WINDOW = 5;
const DEFAULT_DUNGEON_SPAN = 4;
const dungeonAreaIndex = keyedCache<GuideDungeon[], string>();

export interface PendingGap {
  zone: string;
  fromLevel: number;
  startLevel: number;
}

export type GapResolution = "stay" | "fill" | "early";

export function guideZone(zoneName: string | null | undefined): GuideZone | null {
  for (const zone of window.ZONE_GUIDE.zones) {
    if (zone.name === zoneName) {
      return zone;
    }
  }
  return null;
}

function tierRank(tier: string): number {
  const rank = window.ZONE_GUIDE.tierOrder.indexOf(tier);
  if (rank === -1) {
    return window.ZONE_GUIDE.tierOrder.length;
  }
  return rank;
}

function zoneAllowedForFaction(zone: GuideZone, factionType: string): boolean {
  return zone.faction === "both" || zone.faction === String(factionType).toLowerCase();
}

function emptyRoute(): SavedRoute {
  return { startLevel: null, legs: [] };
}

function characterRoute(character: Character): SavedRoute {
  if (!character.route) {
    character.route = emptyRoute();
  }
  return character.route;
}

function savedRouteOf(character: Character): SavedRoute {
  return character.route || emptyRoute();
}

export function dungeonByName(dungeonName: string): GuideDungeon | null {
  for (const dungeon of window.FOREVER_DUNGEONS) {
    if (dungeon.name === dungeonName) {
      return dungeon;
    }
  }
  return null;
}

function dungeonsByArea(): Map<string, GuideDungeon[]> {
  const dungeons = entriesFor(dungeonAreaIndex, [window.FOREVER_DUNGEONS]);
  if (dungeons.size === 0) {
    for (const dungeon of window.FOREVER_DUNGEONS) {
      for (const areaName of dungeon.areas) {
        const parts = dungeons.get(areaName) || [];
        parts.push(dungeon);
        dungeons.set(areaName, parts);
      }
    }
  }
  return dungeons;
}

export function dungeonPartsForArea(areaName: string | undefined): GuideDungeon[] {
  if (areaName === undefined) {
    return [];
  }
  return dungeonsByArea().get(areaName) || [];
}

export function dungeonForArea(areaName: string | undefined): GuideDungeon | null {
  return dungeonPartsForArea(areaName)[0] || null;
}

export function dungeonOfSource(source: ItemSource): GuideDungeon | null {
  if (source.dungeon) {
    return dungeonByName(source.dungeon);
  }
  return dungeonForArea(source.zone);
}

export function instanceNameOf(dungeonName: string): string {
  const dungeon = dungeonByName(dungeonName);
  if (dungeon === null || dungeon.instance === undefined) {
    return dungeonName;
  }
  return dungeon.instance;
}

function dungeonName(dungeon: GuideDungeon): string {
  return dungeon.name;
}

function namesForPlace(placeName: string): string[] {
  const parts = dungeonPartsForArea(placeName);
  if (parts.length === 0) {
    return [placeName];
  }
  return parts.map(dungeonName);
}

function namesForPlaces(placeNames: string[]): string[] {
  const names: string[] = [];
  for (const placeName of placeNames) {
    for (const name of namesForPlace(placeName)) {
      if (names.indexOf(name) === -1) {
        names.push(name);
      }
    }
  }
  return names;
}

function renameSplitLeg(leg: SavedLeg): void {
  if (leg.zone !== null) {
    leg.zone = namesForPlace(leg.zone)[0];
  }
  if (Array.isArray(leg.removedZones)) {
    leg.removedZones = namesForPlaces(leg.removedZones);
  }
}

function isSavedLeg(leg: SavedLeg | null): boolean {
  return leg !== null && typeof leg === "object" && (leg.zone === null || typeof leg.zone === "string") && typeof leg.toLevel === "number" && (leg.removedZones === undefined || Array.isArray(leg.removedZones));
}

export function isSavedRoute(saved: unknown): boolean {
  const route = saved as SavedRoute | null | undefined;
  return Boolean(route) && Array.isArray(route?.legs) && route.legs.every(isSavedLeg) && (route.startLevel === null || route.startLevel === undefined || typeof route.startLevel === "number");
}

export function dropBrokenRoute(character: Character): void {
  if (character.route !== undefined && !isSavedRoute(character.route)) {
    delete character.route;
  }
}

export function renameSplitDungeons(character: Character): void {
  if (Array.isArray(character.skippedDungeons)) {
    character.skippedDungeons = namesForPlaces(character.skippedDungeons);
  }
  if (character.route && Array.isArray(character.route.legs)) {
    character.route.legs.forEach(renameSplitLeg);
  }
}

function holdsSpawn(part: GuideDungeon, spawns: QuestSpawns): boolean {
  for (const creatureId of spawns.creatureIds) {
    if ((part.creatureIds || []).indexOf(creatureId) !== -1) {
      return true;
    }
  }
  for (const objectId of spawns.objectIds) {
    if ((part.objectIds || []).indexOf(objectId) !== -1) {
      return true;
    }
  }
  return false;
}

function firstPartHolding(parts: GuideDungeon[], spawns: QuestSpawns): number {
  for (let index = 0; index < parts.length; index += 1) {
    if (holdsSpawn(parts[index], spawns)) {
      return index;
    }
  }
  return -1;
}

export interface QuestParts {
  pickUpBefore: GuideDungeon;
  doneIn: GuideDungeon;
}

function partsHolding(parts: GuideDungeon[], spawnList: QuestSpawns[]): QuestParts | null {
  let first = -1;
  let last = -1;
  for (const spawns of spawnList) {
    const index = firstPartHolding(parts, spawns);
    if (index === -1) {
      continue;
    }
    if (first === -1 || index < first) {
      first = index;
    }
    last = Math.max(last, index);
  }
  if (first === -1) {
    return null;
  }
  return { pickUpBefore: parts[first], doneIn: parts[last] };
}

export function questParts(parts: GuideDungeon[], spawnSets: QuestSpawnSets): QuestParts {
  return partsHolding(parts, spawnSets.objectives) || partsHolding(parts, spawnSets.givers) || { pickUpBefore: parts[0], doneIn: parts[0] };
}

export function partOfCreature(parts: GuideDungeon[], creatureId: number): GuideDungeon {
  return parts[Math.max(firstPartHolding(parts, { creatureIds: [creatureId], objectIds: [] }), 0)];
}

export function dungeonStartLevel(dungeon: GuideDungeon): number {
  return dungeon.minLevel;
}

function dungeonGuideOf(dungeon: GuideDungeon): DungeonGuideEntry {
  return (window.ZONE_GUIDE.dungeonGuide || {})[dungeon.name] || {};
}

function dungeonEndLevel(dungeon: GuideDungeon): number {
  const handSet = dungeonGuideOf(dungeon).endLevel;
  if (handSet !== undefined) {
    return handSet;
  }
  return Math.min(MAX_CHARACTER_LEVEL, dungeonStartLevel(dungeon) + DEFAULT_DUNGEON_SPAN);
}

function dungeonTier(guide: DungeonGuideEntry, factionType: string): string {
  const side = String(factionType).toLowerCase();
  if (side === "horde" && guide.hordeTier) {
    return guide.hordeTier;
  }
  if (side === "alliance" && guide.allianceTier) {
    return guide.allianceTier;
  }
  return guide.tier || "";
}

function dungeonAsZone(dungeon: GuideDungeon, factionType: string): GuideZone {
  const guide = dungeonGuideOf(dungeon);
  return { name: dungeon.name, tier: dungeonTier(guide, factionType), minLevel: dungeonStartLevel(dungeon), maxLevel: dungeonEndLevel(dungeon), faction: dungeon.faction || "both", note: guide.note || "", isDungeon: true };
}

function levelingDungeons(factionType: string): GuideZone[] {
  const places: GuideZone[] = [];
  for (const dungeon of window.FOREVER_DUNGEONS) {
    if (dungeonStartLevel(dungeon) < MAX_CHARACTER_LEVEL) {
      places.push(dungeonAsZone(dungeon, factionType));
    }
  }
  return places;
}

export function pathPlace(placeName: string | null | undefined, factionType: string): GuideZone | null {
  const zone = guideZone(placeName);
  if (zone !== null || !placeName) {
    return zone;
  }
  const dungeon = dungeonByName(placeName);
  if (dungeon === null) {
    return null;
  }
  return dungeonAsZone(dungeon, factionType);
}

export function routeLegs(character: Character, snapshot: Snapshot): RouteLeg[] {
  const route = savedRouteOf(character);
  const legs: RouteLeg[] = [];
  let level = route.startLevel || snapshot.level;
  for (const leg of route.legs) {
    let toLevel = leg.toLevel;
    if (toLevel <= level) {
      toLevel = level + 1;
    }
    legs.push({ zone: leg.zone, fromLevel: level, toLevel: toLevel, removedZones: leg.removedZones || [] });
    level = toLevel;
  }
  return legs;
}

export function routeEndLevel(character: Character, snapshot: Snapshot): number {
  const legs = routeLegs(character, snapshot);
  if (legs.length === 0) {
    return snapshot.level;
  }
  return legs[legs.length - 1].toLevel;
}

function tierDifference(first: GuideZone, second: GuideZone): number {
  return tierRank(first.tier) - tierRank(second.tier);
}

function compareZoneSuggestions(first: GuideZone, second: GuideZone): number {
  return tierDifference(first, second) || first.minLevel - second.minLevel;
}

function tierThenNewest(first: GuideZone, second: GuideZone): number {
  return tierDifference(first, second) || second.minLevel - first.minLevel;
}

export function earliestStart(place: GuideZone): number {
  if (place.isDungeon) {
    return place.minLevel;
  }
  return place.minLevel - 1;
}

export interface ZoneSuggestions {
  ready: GuideZone[];
  later: GuideZone[];
  areDungeons: boolean;
}

export interface ShownZoneSuggestions {
  ready: GuideZone[];
  later: GuideZone[];
  hiddenCount: number;
}

const SUGGESTED_ZONES = 3;

export function shownZoneSuggestions(suggestions: { ready: GuideZone[]; later: GuideZone[] }, showsAll: boolean): ShownZoneSuggestions {
  if (showsAll) {
    return { ready: suggestions.ready, later: suggestions.later, hiddenCount: 0 };
  }
  const ready = suggestions.ready.slice(0, SUGGESTED_ZONES);
  const later = suggestions.later.slice(0, SUGGESTED_ZONES - ready.length);
  const hiddenCount = suggestions.ready.length + suggestions.later.length - ready.length - later.length;
  return { ready: ready, later: later, hiddenCount: hiddenCount };
}

function hasOpenDungeon(level: number, factionType: string): boolean {
  return levelingDungeons(factionType).some(function isOpen(dungeon) {
    return zoneAllowedForFaction(dungeon, factionType) && earliestStart(dungeon) <= level;
  });
}

function isStartingZoneOf(zone: GuideZone, raceId: number | undefined): boolean {
  return raceId !== undefined && (zone.races || []).indexOf(raceId) !== -1;
}

export function nextZoneSuggestions(level: number, factionType: string, previousZone: string | null, dungeons: boolean, raceId?: number): ZoneSuggestions {
  const ready: GuideZone[] = [];
  const later: GuideZone[] = [];
  const areDungeons = dungeons && hasOpenDungeon(level, factionType);
  let places = window.ZONE_GUIDE.zones;
  let compareReady = compareZoneSuggestions;
  if (areDungeons) {
    places = levelingDungeons(factionType);
    compareReady = tierThenNewest;
  }
  for (const zone of places) {
    if (!zoneAllowedForFaction(zone, factionType) || zone.name === previousZone) {
      continue;
    }
    if (earliestStart(zone) <= level && level < zone.maxLevel) {
      ready.push(zone);
    } else if (earliestStart(zone) > level && zone.minLevel <= level + LATER_ZONE_WINDOW) {
      later.push(zone);
    }
  }
  ready.sort(function ownStartingZoneFirst(first, second) {
    return Number(isStartingZoneOf(second, raceId)) - Number(isStartingZoneOf(first, raceId)) || compareReady(first, second);
  });
  later.sort(compareZoneSuggestions);
  return { ready: ready, later: later, areDungeons: areDungeons };
}

export function lastZoneOf(legs: RouteLeg[]): string | null {
  if (legs.length === 0) {
    return null;
  }
  return legs[legs.length - 1].zone;
}

export function pathSuggestions(character: Character, snapshot: Snapshot, dungeons: boolean): ZoneSuggestions {
  return nextZoneSuggestions(routeEndLevel(character, snapshot), snapshot.factionType, lastZoneOf(routeLegs(character, snapshot)), dungeons, snapshot.raceId);
}

export function defaultLegEnd(zone: GuideZone, fromLevel: number): number {
  return Math.min(MAX_CHARACTER_LEVEL, Math.max(fromLevel + 1, zone.maxLevel));
}

function addLeg(character: Character, snapshot: Snapshot, zoneName: string, toLevel: number): void {
  const route = characterRoute(character);
  if (route.legs.length === 0) {
    route.startLevel = snapshot.level;
  }
  route.legs.push({ zone: zoneName, toLevel: toLevel });
}

function dungeonLeg(dungeon: GuideDungeon): RouteLeg {
  return { zone: dungeon.name, fromLevel: dungeonStartLevel(dungeon), toLevel: MAX_CHARACTER_LEVEL, anywhere: true };
}

function isLegOfSource(leg: RouteLeg, source: ItemSource, dungeon: GuideDungeon | null): boolean {
  return leg.zone === source.zone || (dungeon !== null && dungeon.name === leg.zone);
}

export function activeRouteLegs(character: Character, snapshot: Snapshot): RouteLeg[] {
  if (!isRouteActive(character)) {
    return [];
  }
  return routeLegs(character, snapshot);
}

export function legsForSource(pathLegs: RouteLeg[], source: ItemSource): RouteLeg[] {
  const legs: RouteLeg[] = [];
  const dungeon = dungeonOfSource(source);
  for (const leg of pathLegs) {
    if (isLegOfSource(leg, source, dungeon)) {
      legs.push(leg);
    }
  }
  if (dungeon !== null) {
    legs.push(dungeonLeg(dungeon));
  }
  return legs;
}

export function legForSource(character: Character, snapshot: Snapshot, source: ItemSource): RouteLeg | null {
  const legs = legsForSource(routeLegs(character, snapshot), source);
  if (legs.length === 0) {
    return null;
  }
  return legs[0];
}

export function isRouteActive(character: Character): boolean {
  return Boolean(character.route && character.route.legs.length > 0);
}

export function chooseZone(character: Character, snapshot: Snapshot, zoneName: string): PendingGap | null {
  const zone = pathPlace(zoneName, snapshot.factionType);
  if (zone === null) {
    return null;
  }
  const end = routeEndLevel(character, snapshot);
  if (earliestStart(zone) > end) {
    return { zone: zoneName, fromLevel: end, startLevel: zone.minLevel };
  }
  addLeg(character, snapshot, zoneName, defaultLegEnd(zone, end));
  return null;
}

export function isGapAtPathEnd(gap: PendingGap, character: Character, snapshot: Snapshot): boolean {
  return gap.fromLevel === routeEndLevel(character, snapshot);
}

export function resolveGap(character: Character, snapshot: Snapshot, gap: PendingGap, resolution: GapResolution, fillerZone: string | undefined): void {
  const route = characterRoute(character);
  const zone = pathPlace(gap.zone, snapshot.factionType);
  if (resolution === "stay" && route.legs.length > 0) {
    route.legs[route.legs.length - 1].toLevel = gap.startLevel;
  } else if (resolution === "fill" && fillerZone !== undefined) {
    addLeg(character, snapshot, fillerZone, gap.startLevel);
  }
  if (zone !== null) {
    addLeg(character, snapshot, gap.zone, defaultLegEnd(zone, routeEndLevel(character, snapshot)));
  }
}

export function updateLegEnd(character: Character, snapshot: Snapshot, index: number, value: string): string[] {
  const route = characterRoute(character);
  const legs = routeLegs(character, snapshot);
  const level = Math.max(legs[index].fromLevel + 1, Math.min(MAX_CHARACTER_LEVEL, Math.floor(Number(value)) || legs[index].toLevel));
  route.legs[index].toLevel = level;
  const kept = route.legs.slice(0, index + 1);
  const removedZones: string[] = [];
  for (const leg of route.legs.slice(index + 1)) {
    if (leg.toLevel > level) {
      kept.push(leg);
    } else if (leg.zone !== null) {
      removedZones.push(leg.zone);
    }
  }
  route.legs = kept;
  return removedZones;
}

export function isEmptyLeg(leg: SavedLeg | RouteLeg | undefined): boolean {
  return leg !== undefined && leg.zone === null;
}

function mergeEmptyLegs(route: SavedRoute, index: number): void {
  const next = route.legs[index + 1];
  if (next !== undefined && isEmptyLeg(next)) {
    route.legs[index].toLevel = next.toLevel;
    route.legs[index].removedZones = (route.legs[index].removedZones || []).concat(next.removedZones || []);
    route.legs.splice(index + 1, 1);
  }
  const previous = route.legs[index - 1];
  if (previous !== undefined && isEmptyLeg(previous)) {
    previous.toLevel = route.legs[index].toLevel;
    previous.removedZones = (previous.removedZones || []).concat(route.legs[index].removedZones || []);
    route.legs.splice(index, 1);
  }
}

function skipReachedLevels(route: SavedRoute, snapshot: Snapshot): void {
  route.startLevel = Math.max(route.startLevel || 0, Math.min(snapshot.level, route.legs[0].toLevel));
}

export function removeLeg(character: Character, snapshot: Snapshot, index: number): void {
  const route = characterRoute(character);
  const removed = route.legs[index];
  if (index === 0) {
    skipReachedLevels(route, snapshot);
  }
  if (index === 0 && route.startLevel === removed.toLevel) {
    route.legs.splice(0, 1);
  } else if (index === route.legs.length - 1) {
    route.legs.splice(index, 1);
    while (route.legs.length > 0 && isEmptyLeg(route.legs[route.legs.length - 1])) {
      route.legs.pop();
    }
  } else {
    const removedZones: string[] = [];
    if (removed.zone !== null) {
      removedZones.push(removed.zone);
    }
    route.legs[index] = { zone: null, toLevel: removed.toLevel, removedZones: removedZones };
    mergeEmptyLegs(route, index);
  }
  if (route.legs.length === 0) {
    route.startLevel = null;
  }
}

function isFinishedLeg(leg: RouteLeg, snapshot: Snapshot): boolean {
  return leg.toLevel + LEVELS_PAST_LEG_END < snapshot.level;
}

function isPathEndReached(legs: RouteLeg[], snapshot: Snapshot): boolean {
  return legs[legs.length - 1].toLevel <= snapshot.level || snapshot.level >= MAX_CHARACTER_LEVEL;
}

function finishedLegCount(legs: RouteLeg[], snapshot: Snapshot): number {
  if (isPathEndReached(legs, snapshot)) {
    return legs.length;
  }
  let finished = 0;
  while (finished < legs.length && isFinishedLeg(legs[finished], snapshot)) {
    finished += 1;
  }
  return finished;
}

function legZoneName(leg: RouteLeg): string {
  return String(leg.zone);
}

export function dropFinishedZones(character: Character, snapshot: Snapshot): string[] {
  if (!isRouteActive(character)) {
    return [];
  }
  const legs = routeLegs(character, snapshot);
  const finished = finishedLegCount(legs, snapshot);
  if (finished === 0) {
    return [];
  }
  const route = characterRoute(character);
  route.legs.splice(0, finished);
  route.startLevel = legs[finished - 1].toLevel;
  if (route.legs.length === 0) {
    route.startLevel = null;
  }
  return legs.slice(0, finished).filter(function hasZone(leg) {
    return !isEmptyLeg(leg);
  }).map(legZoneName);
}

export function fillEmptyLevels(character: Character, index: number, zoneName: string): void {
  const route = characterRoute(character);
  const toLevel = route.legs[index].toLevel;
  const previous = route.legs[index - 1];
  if (previous !== undefined && previous.zone === zoneName) {
    previous.toLevel = toLevel;
    route.legs.splice(index, 1);
    return;
  }
  route.legs[index] = { zone: zoneName, toLevel: toLevel };
}

export function startNextZoneEarlier(character: Character, index: number): void {
  characterRoute(character).legs.splice(index, 1);
}
