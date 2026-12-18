import "../legacy.ts";
import type { GuideZone } from "../types.ts";
import { dungeonEntrance, mapZone, placeForSource } from "./map-popover.ts";
import { dungeonByName } from "../route.ts";

export type MapAttributes = Record<string, string>;

export function mapTargetAttributes(zoneName: string, x: number | null, y: number | null, caption: string): MapAttributes {
  const attributes: MapAttributes = {};
  if (mapZone(zoneName) === null) {
    return attributes;
  }
  attributes["data-map-zone"] = zoneName;
  if (x !== null && y !== null) {
    attributes["data-map-x"] = String(x);
    attributes["data-map-y"] = String(y);
  }
  if (caption) {
    attributes["data-map-caption"] = caption;
  }
  return attributes;
}

export function zoneMapAttributes(zone: GuideZone): MapAttributes {
  const pins: { x: number; y: number }[] = [];
  const captions = [zone.name];
  for (const dungeon of zone.dungeons || []) {
    const entrance = dungeonEntrance(dungeon.name);
    if (entrance !== null && entrance.zone === zone.name) {
      pins.push({ x: entrance.x, y: entrance.y });
      captions.push(dungeon.name + " entrance (" + entrance.x.toFixed(1) + ", " + entrance.y.toFixed(1) + ")");
    }
  }
  const attributes = mapTargetAttributes(zone.name, null, null, captions.join(" · "));
  if (pins.length > 0 && attributes["data-map-zone"]) {
    attributes["data-map-pins"] = JSON.stringify(pins);
  }
  return attributes;
}

function dungeonMapAttributes(dungeonName: string): MapAttributes {
  const place = placeForSource({ zone: dungeonName });
  return mapTargetAttributes(place.zone, place.x, place.y, place.caption);
}

export function placeMapAttributes(zone: GuideZone): MapAttributes {
  if (zone.isDungeon) {
    return dungeonMapAttributes(zone.name);
  }
  return zoneMapAttributes(zone);
}

export function hasMap(attributes: MapAttributes): boolean {
  return attributes["data-map-zone"] !== undefined;
}

function dungeonLabel(dungeon: { name: string }): string {
  const known = dungeonByName(dungeon.name);
  if (known === null) {
    return dungeon.name;
  }
  return known.name + " (" + known.minLevel + "+)";
}

function zoneAbout(zone: GuideZone): string {
  const parts = [zone.name];
  if (zone.note) {
    parts.push(zone.note);
  }
  const dungeons = (zone.dungeons || []).map(dungeonLabel);
  if (dungeons.length > 0) {
    parts.push("Dungeons: " + dungeons.join(", "));
  }
  return parts.join(" · ");
}

export function zoneChoiceAttributes(zone: GuideZone): MapAttributes {
  if (zone.isDungeon) {
    return dungeonMapAttributes(zone.name);
  }
  const attributes = zoneMapAttributes(zone);
  if (!hasMap(attributes)) {
    return { title: zoneAbout(zone) };
  }
  attributes["data-map-caption"] = zoneAbout(zone);
  return attributes;
}
