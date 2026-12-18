import "../legacy.ts";
import { guideZone, isEmptyLeg, isGapAtPathEnd, MAX_CHARACTER_LEVEL, nextZoneSuggestions, routeEndLevel, routeLegs, shownZoneSuggestions } from "../route.ts";
import type { PendingGap } from "../route.ts";
import type { Character, GuideZone, RouteLeg, Snapshot } from "../types.ts";
import { hasMap, zoneChoiceAttributes, zoneMapAttributes } from "./map-target.ts";
import type { MapAttributes } from "./map-target.ts";
import { tierColor } from "./tiers.ts";
import { routeEditor, selectedPlayer } from "../state.ts";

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
  suggestions: ZoneSuggestions;
}

interface ZoneChoicesView {
  ready: ZoneChoiceRow[];
  later: ZoneChoiceRow[];
  toggleText: string;
  showsToggle: boolean;
}

interface RouteLegView {
  tier: string;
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
  return zoneMapAttributes(zone);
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

function routeLegWarnings(leg: RouteLeg, zone: GuideZone | null): string[] {
  const found: string[] = [];
  if (zone === null) {
    return found;
  }
  if (leg.toLevel > zone.maxLevel + 1) {
    found.push(" past the zone's range, quests turn green");
  }
  if (leg.fromLevel + 1 < zone.minLevel) {
    found.push(" · starts before the zone's level " + zone.minLevel + ", quests will be harder");
  }
  return found;
}

export function routeLegView(leg: RouteLeg, index: number, level: number): RouteLegView {
  const zone = guideZone(leg.zone);
  const tier = routeLegTier(zone);
  const mapAttributes = routeLegMapAttributes(zone);
  return {
    tier: tier,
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

function nextZoneQuestion(legs: RouteLeg[], endLevel: number): string {
  if (legs.length === 0) {
    return "Where are you leveling now?";
  }
  return "From level " + endLevel + ", where next?";
}

function routeZoneSuggestions(snapshot: Snapshot, legs: RouteLeg[], endLevel: number): ZoneSuggestions {
  let previousZone: string | null = null;
  if (legs.length > 0) {
    previousZone = legs[legs.length - 1].zone;
  }
  return nextZoneSuggestions(endLevel, snapshot.factionType, previousZone);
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
  let suggestions: ZoneSuggestions = { ready: [], later: [] };
  if (asksWhereNext(pendingGap, status)) {
    suggestions = routeZoneSuggestions(panel.snapshot, legs, endLevel);
  }
  return {
    snapshot: panel.snapshot,
    legs: legs,
    rows: legs.map(legRow),
    pendingGap: pendingGap,
    hasEmptyLevels: status === "empty-levels",
    isDone: status === "done",
    question: nextZoneQuestion(legs, endLevel),
    suggestions: suggestions
  };
}

function readyChoice(zone: GuideZone): ZoneChoiceRow {
  return { zone: zone, label: zone.minLevel + "–" + zone.maxLevel };
}

function laterChoice(zone: GuideZone): ZoneChoiceRow {
  return { zone: zone, label: "starts at " + zone.minLevel };
}

function zoneToggleText(showsAll: boolean, hiddenCount: number): string {
  if (showsAll) {
    return "Show fewer zones";
  }
  return "Show all zones (" + hiddenCount + " more)";
}

export function zoneChoicesView(panel: RoutePanelView | null, showsAll: boolean): ZoneChoicesView {
  let suggestions: ZoneSuggestions = { ready: [], later: [] };
  if (panel !== null) {
    suggestions = panel.suggestions;
  }
  const shown = shownZoneSuggestions(suggestions, showsAll);
  return {
    ready: shown.ready.map(readyChoice),
    later: shown.later.map(laterChoice),
    toggleText: zoneToggleText(showsAll, shown.hiddenCount),
    showsToggle: shown.hiddenCount > 0 || showsAll
  };
}

interface ZoneChoiceView {
  mapAttributes: MapAttributes;
  classes: string;
}

function zoneChoiceClasses(zone: GuideZone, attributes: MapAttributes): string {
  const classNames = ["zone-choice", tierColor(zone.tier)];
  if (hasMap(attributes)) {
    classNames.push("has-map");
  }
  return classNames.join(" ");
}

export function zoneChoiceView(zone: GuideZone): ZoneChoiceView {
  const mapAttributes = zoneChoiceAttributes(zone);
  return { mapAttributes: mapAttributes, classes: zoneChoiceClasses(zone, mapAttributes) };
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

function emptyLevelsFillers(leg: RouteLeg, nextZone: string, factionType: string): ZoneFiller[] {
  const removedZones = removedZonesOf(leg);
  const fillers: ZoneFiller[] = [];
  for (const zone of nextZoneSuggestions(leg.fromLevel, factionType, nextZone).ready) {
    if (removedZones.indexOf(zone.name) === -1 && fillers.length < FILLER_ZONES_SHOWN) {
      fillers.push(zoneFiller(zone, " " + zone.name + " from " + leg.fromLevel + " to " + leg.toLevel));
    }
  }
  return fillers;
}

function emptyLevelsEarlyText(leg: RouteLeg, nextZone: string): string {
  let text = "Start " + nextZone + " at " + leg.fromLevel;
  const next = guideZone(nextZone);
  if (next !== null && next.minLevel > leg.fromLevel + 1) {
    text += " (quests will be harder)";
  }
  return text;
}

export function emptyLevelsView(leg: RouteLeg, nextZone: string, factionType: string): EmptyLevelsView {
  return {
    question: emptyLevelsQuestion(leg),
    fillers: emptyLevelsFillers(leg, nextZone, factionType),
    startEarlyText: emptyLevelsEarlyText(leg, nextZone)
  };
}

function stayInZoneText(gap: PendingGap, legs: RouteLeg[]): string {
  if (legs.length === 0) {
    return "";
  }
  return "Stay in " + legs[legs.length - 1].zone + " until " + gap.startLevel;
}

function gapFillerChoices(gap: PendingGap, factionType: string): ZoneFiller[] {
  const fillers: ZoneFiller[] = [];
  for (const zone of nextZoneSuggestions(gap.fromLevel, factionType, gap.zone).ready.slice(0, FILLER_ZONES_SHOWN)) {
    fillers.push(zoneFiller(zone, " Fill " + gap.fromLevel + "–" + gap.startLevel + " in " + zone.name));
  }
  return fillers;
}

export function gapResolverView(gap: PendingGap, legs: RouteLeg[], factionType: string): GapResolverView {
  return {
    question: gap.zone + " starts at level " + gap.startLevel + ", but your path reaches " + gap.fromLevel + ". How do you want to close the gap?",
    stayText: stayInZoneText(gap, legs),
    fillers: gapFillerChoices(gap, factionType),
    earlyText: "Start " + gap.zone + " early at " + gap.fromLevel + " (quests will be harder)"
  };
}
