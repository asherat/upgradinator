import "../legacy.ts";
import { earliestStart, isEmptyLeg, isGapAtPathEnd, MAX_CHARACTER_LEVEL, nextZoneSuggestions, pathPlace, pathSuggestions, routeEndLevel, routeLegs, shownZoneSuggestions } from "../route.ts";
import type { PendingGap } from "../route.ts";
import type { Character, GuideZone, RouteLeg, Snapshot } from "../types.ts";
import { levelsInDungeons } from "../scoring.ts";
import { questsBeforeDungeon } from "../dungeon-quests.ts";
import { hasMap, placeMapAttributes, zoneChoiceAttributes } from "./map-target.ts";
import type { MapAttributes } from "./map-target.ts";
import { tierColor } from "./tiers.ts";
import { routeEditor, selectedPlayer, state } from "../state.ts";

const FILLER_ZONES_SHOWN = 3;

interface RouteLegRow {
  key: string;
  leg: RouteLeg;
  index: number;
  isEmpty: boolean;
  nextZone: string;
}

type PathStatus = "open" | "empty-levels" | "done";

interface ZoneSuggestions {
  ready: GuideZone[];
  later: GuideZone[];
}

interface ZoneChoiceRow {
  zone: GuideZone;
  label: string;
  upgrades: number;
}

export interface ZoneFiller {
  zone: GuideZone;
  classes: string;
  text: string;
}

interface RoutePanelView {
  snapshot: Snapshot;
  legs: RouteLeg[];
  rows: RouteLegRow[];
  pendingGap: PendingGap | null;
  hasEmptyLevels: boolean;
  isDone: boolean;
  question: string;
  dungeons: boolean;
  suggestions: ZoneSuggestions;
}

interface ZoneChoicesView {
  ready: ZoneChoiceRow[];
  later: ZoneChoiceRow[];
  separatorText: string;
  toggleText: string;
  showsToggle: boolean;
}

interface RouteLegView {
  tier: string;
  questsText: string;
  classes: string;
  mapAttributes: MapAttributes;
  zoneClasses: string;
  tabIndex: number | undefined;
  lowestEnd: number;
  inputId: string;
  endLabel: string;
  warnings: string[];
}

interface EmptyLevelsView {
  question: string;
  fillers: ZoneFiller[];
  startEarlyText: string;
}

interface GapResolverView {
  question: string;
  stayText: string;
  fillers: ZoneFiller[];
  earlyText: string;
}

function routeLegTier(zone: GuideZone | null): string {
  if (zone === null) {
    return "C";
  }
  return zone.tier;
}


function routeLegClasses(leg: RouteLeg, tier: string, level: number): string {
  const classNames = ["route-leg", tierColor(tier)];
  if (level >= leg.fromLevel && level < leg.toLevel) {
    classNames.push("route-leg-current");
  }
  if (level >= leg.toLevel) {
    classNames.push("route-leg-done");
  }
  return classNames.join(" ");
}

function routeLegMapAttributes(zone: GuideZone | null): MapAttributes {
  if (zone === null) {
    return {};
  }
  return placeMapAttributes(zone);
}

function routeZoneLabelClasses(attributes: MapAttributes): string {
  if (hasMap(attributes)) {
    return "route-leg-zone has-map";
  }
  return "route-leg-zone";
}

function routeZoneTabIndex(zone: GuideZone | null): number | undefined {
  if (zone === null) {
    return undefined;
  }
  return 0;
}

function pastRangeWarning(place: GuideZone): string {
  if (place.isDungeon) {
    return " past the dungeon's range, it gives little";
  }
  return " past the zone's range, quests turn green";
}

function earlyStartWarning(place: GuideZone): string {
  if (place.isDungeon) {
    return " · it opens at level " + place.minLevel;
  }
  return " · starts before the zone's level " + place.minLevel + ", quests will be harder";
}

function routeLegWarnings(leg: RouteLeg, zone: GuideZone | null): string[] {
  const found: string[] = [];
  if (zone === null) {
    return found;
  }
  if (leg.toLevel > zone.maxLevel + 1) {
    found.push(pastRangeWarning(zone));
  }
  if (leg.fromLevel < earliestStart(zone)) {
    found.push(earlyStartWarning(zone));
  }
  return found;
}

function questsWord(count: number): string {
  if (count === 1) {
    return "1 quest";
  }
  return count + " quests";
}

function legQuestsText(leg: RouteLeg, zone: GuideZone | null, snapshot: Snapshot): string {
  if (zone === null || !zone.isDungeon) {
    return "";
  }
  const first = questsBeforeDungeon(String(leg.zone), leg.toLevel, snapshot, state.questie);
  if (first.count === 0) {
    return "";
  }
  return questsWord(first.count) + " first · " + first.places.join(", ");
}

export function routeLegView(leg: RouteLeg, index: number, snapshot: Snapshot): RouteLegView {
  const zone = pathPlace(leg.zone, snapshot.factionType);
  const tier = routeLegTier(zone);
  const mapAttributes = routeLegMapAttributes(zone);
  const level = snapshot.level;
  return {
    tier: tier,
    questsText: legQuestsText(leg, zone, snapshot),
    classes: routeLegClasses(leg, tier, level),
    mapAttributes: mapAttributes,
    zoneClasses: routeZoneLabelClasses(mapAttributes),
    tabIndex: routeZoneTabIndex(zone),
    lowestEnd: leg.fromLevel + 1,
    inputId: "route-end-" + index,
    endLabel: "Leave " + leg.zone + " at level",
    warnings: routeLegWarnings(leg, zone)
  };
}

function legRow(leg: RouteLeg, index: number, all: RouteLeg[]): RouteLegRow {
  let nextZone = "";
  if (index + 1 < all.length && all[index + 1].zone !== null) {
    nextZone = String(all[index + 1].zone);
  }
  return { key: index + "-" + leg.zone, leg: leg, index: index, isEmpty: isEmptyLeg(leg), nextZone: nextZone };
}

function routePathStatus(endLevel: number, legs: RouteLeg[]): PathStatus {
  if (endLevel < MAX_CHARACTER_LEVEL) {
    return "open";
  }
  if (legs.some(isEmptyLeg)) {
    return "empty-levels";
  }
  return "done";
}

function nextZoneQuestion(legs: RouteLeg[], endLevel: number, dungeons: boolean): string {
  if (dungeons && legs.length === 0) {
    return "Which dungeon now?";
  }
  if (dungeons) {
    return "From level " + endLevel + ", which dungeon next?";
  }
  if (legs.length === 0) {
    return "Where are you leveling now?";
  }
  return "From level " + endLevel + ", where next?";
}

function asksWhereNext(pendingGap: PendingGap | null, status: PathStatus): boolean {
  return pendingGap === null && status === "open";
}

function currentGap(character: Character, snapshot: Snapshot): PendingGap | null {
  const gap = routeEditor.pendingGap;
  if (gap === null || !isGapAtPathEnd(gap, character, snapshot)) {
    return null;
  }
  return gap;
}

export function routePanelView(): RoutePanelView | null {
  const panel = selectedPlayer();
  if (panel === null) {
    return null;
  }
  const legs = routeLegs(panel.character, panel.snapshot);
  const endLevel = routeEndLevel(panel.character, panel.snapshot);
  const status = routePathStatus(endLevel, legs);
  const pendingGap = currentGap(panel.character, panel.snapshot);
  const dungeons = levelsInDungeons(panel.character);
  let suggestions: ZoneSuggestions = { ready: [], later: [] };
  if (asksWhereNext(pendingGap, status)) {
    suggestions = pathSuggestions(panel.character, panel.snapshot, dungeons);
  }
  return {
    snapshot: panel.snapshot,
    legs: legs,
    rows: legs.map(legRow),
    pendingGap: pendingGap,
    hasEmptyLevels: status === "empty-levels",
    isDone: status === "done",
    question: nextZoneQuestion(legs, endLevel, dungeons),
    dungeons: dungeons,
    suggestions: suggestions
  };
}

function upgradesIn(zone: GuideZone): number {
  return state.zoneUpgradeCounts[zone.name] || 0;
}

function readyChoice(zone: GuideZone): ZoneChoiceRow {
  return { zone: zone, label: zone.minLevel + "–" + zone.maxLevel, upgrades: upgradesIn(zone) };
}

function laterChoice(zone: GuideZone): ZoneChoiceRow {
  return { zone: zone, label: "starts at " + zone.minLevel, upgrades: upgradesIn(zone) };
}

function laterSeparatorText(dungeons: boolean): string {
  if (dungeons) {
    return "Needs something else first";
  }
  return "Needs a filler zone first";
}

function zoneToggleText(showsAll: boolean, hiddenCount: number, dungeons: boolean): string {
  let places = "zones";
  if (dungeons) {
    places = "dungeons";
  }
  if (showsAll) {
    return "Show fewer " + places;
  }
  return "Show all " + places + " (" + hiddenCount + " more)";
}

export function zoneChoicesView(panel: RoutePanelView | null, showsAll: boolean): ZoneChoicesView {
  let suggestions: ZoneSuggestions = { ready: [], later: [] };
  let dungeons = false;
  if (panel !== null) {
    suggestions = panel.suggestions;
    dungeons = panel.dungeons;
  }
  const shown = shownZoneSuggestions(suggestions, showsAll);
  return {
    ready: shown.ready.map(readyChoice),
    later: shown.later.map(laterChoice),
    separatorText: laterSeparatorText(dungeons),
    toggleText: zoneToggleText(showsAll, shown.hiddenCount, dungeons),
    showsToggle: shown.hiddenCount > 0 || showsAll
  };
}

interface ZoneChoiceView {
  mapAttributes: MapAttributes;
  classes: string;
  upgradesText: string;
  upgradesLabel: string;
}

function zoneChoiceClasses(zone: GuideZone, attributes: MapAttributes): string {
  const classNames = ["zone-choice", tierColor(zone.tier)];
  if (hasMap(attributes)) {
    classNames.push("has-map");
  }
  return classNames.join(" ");
}

function upgradesLabel(upgrades: number): string {
  if (upgrades === 1) {
    return "1 slot with an upgrade here";
  }
  return upgrades + " slots with an upgrade here";
}

export function zoneChoiceView(zone: GuideZone, upgrades: number): ZoneChoiceView {
  const mapAttributes = zoneChoiceAttributes(zone);
  return { mapAttributes: mapAttributes, classes: zoneChoiceClasses(zone, mapAttributes), upgradesText: upgrades + "↑", upgradesLabel: upgradesLabel(upgrades) };
}

function zoneFiller(zone: GuideZone, text: string): ZoneFiller {
  return { zone: zone, classes: "route-gap-option " + tierColor(zone.tier), text: text };
}

function removedZonesOf(leg: RouteLeg): string[] {
  return leg.removedZones || [];
}

function emptyLevelsQuestion(leg: RouteLeg): string {
  return "Levels " + leg.fromLevel + "–" + leg.toLevel + " are empty (you removed " + removedZonesOf(leg).join(" and ") + "). Where do you want to level instead?";
}

function emptyLevelsFillers(leg: RouteLeg, nextZone: string, factionType: string, dungeons: boolean): ZoneFiller[] {
  const removedZones = removedZonesOf(leg);
  const fillers: ZoneFiller[] = [];
  for (const zone of nextZoneSuggestions(leg.fromLevel, factionType, nextZone, dungeons).ready) {
    if (removedZones.indexOf(zone.name) === -1 && fillers.length < FILLER_ZONES_SHOWN) {
      fillers.push(zoneFiller(zone, " " + zone.name + " from " + leg.fromLevel + " to " + leg.toLevel));
    }
  }
  return fillers;
}

function emptyLevelsEarlyText(leg: RouteLeg, nextZone: string, factionType: string): string {
  let text = "Start " + nextZone + " at " + leg.fromLevel;
  const next = pathPlace(nextZone, factionType);
  if (next !== null && !next.isDungeon && next.minLevel > leg.fromLevel + 1) {
    text += " (quests will be harder)";
  }
  return text;
}

export function emptyLevelsView(leg: RouteLeg, nextZone: string, factionType: string, dungeons: boolean): EmptyLevelsView {
  return {
    question: emptyLevelsQuestion(leg),
    fillers: emptyLevelsFillers(leg, nextZone, factionType, dungeons),
    startEarlyText: emptyLevelsEarlyText(leg, nextZone, factionType)
  };
}

function stayInZoneText(gap: PendingGap, legs: RouteLeg[]): string {
  if (legs.length === 0) {
    return "";
  }
  return "Stay in " + legs[legs.length - 1].zone + " until " + gap.startLevel;
}

function gapFillerChoices(gap: PendingGap, factionType: string, dungeons: boolean): ZoneFiller[] {
  const fillers: ZoneFiller[] = [];
  for (const zone of nextZoneSuggestions(gap.fromLevel, factionType, gap.zone, dungeons).ready.slice(0, FILLER_ZONES_SHOWN)) {
    fillers.push(zoneFiller(zone, " Fill " + gap.fromLevel + "–" + gap.startLevel + " in " + zone.name));
  }
  return fillers;
}

function gapEarlyText(gap: PendingGap, factionType: string): string {
  const place = pathPlace(gap.zone, factionType);
  if (place !== null && place.isDungeon) {
    return "Start " + gap.zone + " early at " + gap.fromLevel;
  }
  return "Start " + gap.zone + " early at " + gap.fromLevel + " (quests will be harder)";
}

export function gapResolverView(gap: PendingGap, legs: RouteLeg[], factionType: string, dungeons: boolean): GapResolverView {
  return {
    question: gap.zone + " starts at level " + gap.startLevel + ", but your path reaches " + gap.fromLevel + ". How do you want to close the gap?",
    stayText: stayInZoneText(gap, legs),
    fillers: gapFillerChoices(gap, factionType, dungeons),
    earlyText: gapEarlyText(gap, factionType)
  };
}
