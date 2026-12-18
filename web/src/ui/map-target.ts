import "../legacy.ts";
import type { GuideZone } from "../types.ts";
import { dungeonEntrance, mapZone, placeForSource } from "./map-popover.ts";
import { dungeonByName, instancePartsNamed } from "../route.ts";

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

function dungeonCaption(place: { caption: string }, note: string): string {
  if (!note) {
    return place.caption;
  }
  return place.caption + " · " + note;
}

function dungeonMapAttributes(zone: GuideZone): MapAttributes {
  const place = placeForSource({ zone: zone.name });
  return mapTargetAttributes(place.zone, place.x, place.y, dungeonCaption(place, zone.note));
}

export function placeMapAttributes(zone: GuideZone): MapAttributes {
  if (zone.isDungeon) {
    return dungeonMapAttributes(zone);
  }
  return zoneMapAttributes(zone);
}

export function hasMap(attributes: MapAttributes): boolean {
  return attributes["data-map-zone"] !== undefined;
}

function dungeonLabel(dungeon: { name: string }): string {
  const known = dungeonByName(dungeon.name) || instancePartsNamed(dungeon.name)[0];
  if (known === undefined) {
    return dungeon.name;
  }
  return dungeon.name + " (" + known.minLevel + "+)";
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
    return placeMapAttributes(zone);
  }
  const attributes = zoneMapAttributes(zone);
  if (!hasMap(attributes)) {
    return { title: zoneAbout(zone) };
  }
  attributes["data-map-caption"] = zoneAbout(zone);
  return attributes;
}
