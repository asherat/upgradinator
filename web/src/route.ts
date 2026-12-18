import "./legacy.ts";
import type { Character, GuideDungeon, GuideZone, ItemSource, RouteLeg, SavedLeg, SavedRoute, Snapshot } from "./types.ts";
import { entriesFor, keyedCache } from "./keyed-cache.ts";

export const MAX_CHARACTER_LEVEL = 60;
const LATER_ZONE_WINDOW = 5;
const DEFAULT_DUNGEON_SPAN = 4;
const dungeonAreaIndex = keyedCache<GuideDungeon, string>();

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
  return window.ZONE_GUIDE.tierOrder.indexOf(tier);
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

function dungeonsByArea(): Map<string, GuideDungeon> {
  const dungeons = entriesFor(dungeonAreaIndex, [window.FOREVER_DUNGEONS]);
  if (dungeons.size === 0) {
    for (const dungeon of window.FOREVER_DUNGEONS) {
      for (const areaName of dungeon.areas) {
        if (!dungeons.has(areaName)) {
          dungeons.set(areaName, dungeon);
        }
      }
    }
  }
  return dungeons;
}

export function dungeonForArea(areaName: string | undefined): GuideDungeon | null {
  if (areaName === undefined) {
    return null;
  }
  return dungeonsByArea().get(areaName) || null;
}

export function dungeonStartLevel(dungeon: GuideDungeon): number {
  return dungeon.minLevel;
}

function dungeonEndLevel(dungeon: GuideDungeon): number {
  const handSet = (window.ZONE_GUIDE.dungeonEndLevels || {})[dungeon.name];
  if (handSet !== undefined) {
    return handSet;
  }
  return Math.min(MAX_CHARACTER_LEVEL, dungeon.minLevel + DEFAULT_DUNGEON_SPAN);
}

function dungeonAsZone(dungeon: GuideDungeon): GuideZone {
  return { name: dungeon.name, tier: "", minLevel: dungeon.minLevel, maxLevel: dungeonEndLevel(dungeon), faction: dungeon.faction || "both", note: "", isDungeon: true };
}

function levelingDungeons(): GuideZone[] {
  return window.FOREVER_DUNGEONS.filter(function opensBeforeMaxLevel(dungeon) {
    return dungeon.minLevel < MAX_CHARACTER_LEVEL;
  }).map(dungeonAsZone);
}

export function pathPlace(placeName: string | null | undefined): GuideZone | null {
  const zone = guideZone(placeName);
  if (zone !== null || !placeName) {
    return zone;
  }
  const dungeon = dungeonByName(placeName);
  if (dungeon === null) {
    return null;
  }
  return dungeonAsZone(dungeon);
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
    const routeLeg: RouteLeg = { zone: leg.zone, fromLevel: level, toLevel: toLevel, removedZones: leg.removedZones || [] };
    if (leg.dungeon) {
      routeLeg.dungeon = true;
    }
    legs.push(routeLeg);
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

function compareZoneSuggestions(first: GuideZone, second: GuideZone): number {
  if (tierRank(first.tier) !== tierRank(second.tier)) {
    return tierRank(first.tier) - tierRank(second.tier);
  }
  return first.minLevel - second.minLevel;
}

function newestFirst(first: GuideZone, second: GuideZone): number {
  return second.minLevel - first.minLevel;
}

function soonestFirst(first: GuideZone, second: GuideZone): number {
  return first.minLevel - second.minLevel;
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

export function nextZoneSuggestions(level: number, factionType: string, previousZone: string | null, dungeons: boolean): { ready: GuideZone[]; later: GuideZone[] } {
  const ready: GuideZone[] = [];
  const later: GuideZone[] = [];
  let places = window.ZONE_GUIDE.zones;
  let compareReady = compareZoneSuggestions;
  let compareLater = compareZoneSuggestions;
  let earlyLevels = 1;
  if (dungeons) {
    places = levelingDungeons();
    compareReady = newestFirst;
    compareLater = soonestFirst;
    earlyLevels = 0;
  }
  for (const zone of places) {
    if (!zoneAllowedForFaction(zone, factionType) || zone.name === previousZone) {
      continue;
    }
    if (zone.minLevel <= level + earlyLevels && level < zone.maxLevel) {
      ready.push(zone);
    } else if (zone.minLevel > level + earlyLevels && zone.minLevel <= level + LATER_ZONE_WINDOW) {
      later.push(zone);
    }
  }
  ready.sort(compareReady);
  later.sort(compareLater);
  return { ready: ready, later: later };
}

function defaultLegEnd(zone: GuideZone, fromLevel: number): number {
  return Math.min(MAX_CHARACTER_LEVEL, Math.max(fromLevel + 1, zone.maxLevel));
}

function savedLeg(place: GuideZone, toLevel: number): SavedLeg {
  const leg: SavedLeg = { zone: place.name, toLevel: toLevel };
  if (place.isDungeon) {
    leg.dungeon = true;
  }
  return leg;
}

function addLeg(character: Character, snapshot: Snapshot, place: GuideZone, toLevel: number): void {
  const route = characterRoute(character);
  if (route.legs.length === 0) {
    route.startLevel = snapshot.level;
  }
  route.legs.push(savedLeg(place, toLevel));
}

function dungeonLeg(dungeon: GuideDungeon): RouteLeg {
  return { zone: dungeon.name, fromLevel: dungeonStartLevel(dungeon), toLevel: MAX_CHARACTER_LEVEL, dungeon: true, anywhere: true };
}

function isLegOfSource(leg: RouteLeg, source: ItemSource): boolean {
  if (leg.zone === source.zone) {
    return true;
  }
  const dungeon = dungeonForArea(source.zone);
  return leg.dungeon === true && dungeon !== null && dungeon.name === leg.zone;
}

export function activeRouteLegs(character: Character, snapshot: Snapshot): RouteLeg[] {
  if (!isRouteActive(character)) {
    return [];
  }
  return routeLegs(character, snapshot);
}

export function legsForSource(pathLegs: RouteLeg[], source: ItemSource): RouteLeg[] {
  const legs: RouteLeg[] = [];
  for (const leg of pathLegs) {
    if (isLegOfSource(leg, source)) {
      legs.push(leg);
    }
  }
  const dungeon = dungeonForArea(source.zone);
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
  const zone = pathPlace(zoneName);
  if (zone === null) {
    return null;
  }
  const end = routeEndLevel(character, snapshot);
  if (zone.minLevel > end + 1 || (zone.isDungeon === true && zone.minLevel > end)) {
    return { zone: zoneName, fromLevel: end, startLevel: zone.minLevel };
  }
  addLeg(character, snapshot, zone, defaultLegEnd(zone, end));
  return null;
}

export function isGapAtPathEnd(gap: PendingGap, character: Character, snapshot: Snapshot): boolean {
  return gap.fromLevel === routeEndLevel(character, snapshot);
}

export function resolveGap(character: Character, snapshot: Snapshot, gap: PendingGap, resolution: GapResolution, fillerZone: string | undefined): void {
  const route = characterRoute(character);
  const zone = pathPlace(gap.zone);
  const filler = pathPlace(fillerZone);
  if (resolution === "stay" && route.legs.length > 0) {
    route.legs[route.legs.length - 1].toLevel = gap.startLevel;
  } else if (resolution === "fill" && filler !== null) {
    addLeg(character, snapshot, filler, gap.startLevel);
  }
  if (zone !== null) {
    addLeg(character, snapshot, zone, defaultLegEnd(zone, routeEndLevel(character, snapshot)));
  }
}

export function updateLegEnd(character: Character, snapshot: Snapshot, index: number, value: string): void {
  const route = characterRoute(character);
  const legs = routeLegs(character, snapshot);
  const level = Math.max(legs[index].fromLevel + 1, Math.min(MAX_CHARACTER_LEVEL, Number(value) || legs[index].toLevel));
  route.legs[index].toLevel = level;
  const kept = route.legs.slice(0, index + 1);
  for (const leg of route.legs.slice(index + 1)) {
    if (leg.toLevel > level) {
      kept.push(leg);
    }
  }
  route.legs = kept;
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

export function removeLeg(character: Character, index: number): void {
  const route = characterRoute(character);
  const removed = route.legs[index];
  if (index === route.legs.length - 1) {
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
  return leg.toLevel <= snapshot.level;
}

function legZoneName(leg: RouteLeg): string {
  return String(leg.zone);
}

export function dropFinishedZones(character: Character, snapshot: Snapshot): string[] {
  if (!isRouteActive(character)) {
    return [];
  }
  const legs = routeLegs(character, snapshot);
  let finished = 0;
  while (finished < legs.length && isFinishedLeg(legs[finished], snapshot)) {
    finished += 1;
  }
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
  const place = pathPlace(zoneName);
  if (place === null) {
    return;
  }
  route.legs[index] = savedLeg(place, route.legs[index].toLevel);
}

export function startNextZoneEarlier(character: Character, index: number): void {
  characterRoute(character).legs.splice(index, 1);
}
