import "../legacy.ts";
import type { ItemSource } from "../types.ts";
import { hasMap, mapTargetAttributes } from "./map-target.ts";
import type { MapAttributes } from "./map-target.ts";
import { creatureLevelText, creatureRankText, describeSource, joinDetails, questLevelText, questPrefix, sourcePlace } from "./upgrade-card.ts";
import { sourceIcon } from "./icons.ts";
import type { IconName } from "./icons.ts";
import { WOWHEAD_URL } from "../prices.ts";

interface LinkedSource {
  prefix: string;
  url: string;
  name: string;
  suffix: string;
}

interface SourceLineView {
  linked: LinkedSource | null;
  icon: IconName;
  plainText: string;
  mapAttributes: MapAttributes;
  classes: string | undefined;
  tabIndex: number | undefined;
}

function vendorTitleText(source: ItemSource): string {
  if (source.title) {
    return ", " + String(source.title);
  }
  return "";
}

function placeName(source: ItemSource): string | undefined {
  return source.dungeon || source.zone;
}

function linkedDrop(source: ItemSource): LinkedSource {
  const url = WOWHEAD_URL + "npc=" + source.npcId;
  const details = [creatureLevelText(source), creatureRankText(source.rank)];
  if (!source.npc) {
    return { prefix: "Drops in ", url: url, name: placeName(source) || "an unknown place", suffix: joinDetails(details) };
  }
  return { prefix: "Drops from ", url: url, name: source.npc, suffix: joinDetails(details.concat(placeName(source) || "")) };
}

function linkedSourceOf(source: ItemSource): LinkedSource | null {
  if (source.type === "quest") {
    return { prefix: questPrefix(source), url: WOWHEAD_URL + "quest=" + source.questId, name: String(source.quest), suffix: joinDetails([questLevelText(source), placeName(source)]) };
  }
  if (source.type === "vendor") {
    return { prefix: "Vendor: ", url: WOWHEAD_URL + "npc=" + source.npcId, name: String(source.npc), suffix: vendorTitleText(source) + joinDetails([source.zone]) };
  }
  if (source.type === "drop") {
    return linkedDrop(source);
  }
  return null;
}

function sourceMapAttributes(source: ItemSource): MapAttributes {
  const place = sourcePlace(source);
  if (place === null) {
    return {};
  }
  return mapTargetAttributes(place.zone, place.x, place.y, place.caption);
}

function sourceLineClasses(attributes: MapAttributes): string | undefined {
  if (hasMap(attributes)) {
    return "has-map";
  }
  return undefined;
}

function sourceLineTabIndex(attributes: MapAttributes): number | undefined {
  if (hasMap(attributes)) {
    return 0;
  }
  return undefined;
}

function plainSourceText(source: ItemSource, linked: LinkedSource | null): string {
  if (linked !== null) {
    return "";
  }
  return describeSource(source);
}

export function sourceText(source: ItemSource): string {
  const linked = linkedSourceOf(source);
  if (linked === null) {
    return describeSource(source);
  }
  return linked.prefix + linked.name + linked.suffix;
}

export function sourceLineView(source: ItemSource): SourceLineView {
  const linked = linkedSourceOf(source);
  const mapAttributes = sourceMapAttributes(source);
  return {
    linked: linked,
    icon: sourceIcon(source.type),
    plainText: plainSourceText(source, linked),
    mapAttributes: mapAttributes,
    classes: sourceLineClasses(mapAttributes),
    tabIndex: sourceLineTabIndex(mapAttributes)
  };
}
