import type { BossDrops, ItemSource, QuestItem, QuestieData, QuestieItemDetail, QuestieQuest, QuestSpawnSets, QuestSpawns } from "./types.ts";
import { professionOfSkillLine } from "./skill-lines.ts";

export const QUESTIE_FILES = {
  addonName: "QuestieDB",
  fileName: "QuestieDB_Forever.toc",
  dungeonFile: "support/Forever/Zones/dungeons.lua"
};

type CborValue = number | string | boolean | null | CborValue[] | CborMap;
interface CborMap {
  [key: string]: CborValue;
}

type Zones = Record<string, string>;

interface QuestieReader {
  entries: Map<string, string>;
  cache: Map<string, CborValue | null>;
  npcPlaces: Map<number, Place>;
  npcZones: Record<string, number>;
  npcNames: Record<string, string>;
  bossDrops: BossDrops[];
}

export interface Place {
  kind: string;
  name: string;
  title: string;
  zone: string;
  x: number | null;
  y: number | null;
}

export interface ChainStep extends QuestieQuest {
  starter: Place | null;
  requiresAll: number[];
  requiresAny: number[];
}

export interface QuestieDetails extends QuestieData {
  version: string;
  items: Record<string, QuestieItemDetail>;
  quests: Record<string, QuestieQuest>;
  reader: QuestieReader;
  zones: Zones;
  modifiedAt?: number;
  dungeonEntrances?: Record<string, { zone: string; x: number; y: number }>;
  starterCache?: Map<string, Place | null>;
}

export interface Trainer extends Place {
  npcId: number;
  friendlyTo: string;
}

interface QuestPrerequisites {
  group: number[];
  eitherOr: number[];
}

interface QuestieDungeon {
  areaIds: number[];
  name: string;
  zoneId: number;
  x: number;
  y: number;
}

interface NpcInfo {
  id: number;
  name: string;
  title: string;
  minLevel: number;
  maxLevel: number;
  rank: number;
  friendlyTo: string;
  factionTemplate: number;
}

interface CborCursor {
  bytes: Uint8Array;
  view: DataView;
  offset: number;
}

const KEY_PREFIX = "## X-";
const CHUNK_PATTERN = /^~(\d+)~$/;
const ENTITY_PREFIXES = ["Item-", "Npc-", "Object-", "Quest-"];
const ITEM_FIELDS = { npcDrops: 2, objectDrops: 3, questRewards: 6, vendors: 14 };
export const CREATURE_RANK = { elite: 1, rareElite: 2, boss: 3, rare: 4 };
const NPC_FIELDS = { name: 1, minLevel: 4, maxLevel: 5, rank: 6, spawns: 7, zone: 9, factionTemplate: 12, friendlyTo: 13, title: 14 };
const OBJECT_FIELDS = { name: 1, spawns: 4, zone: 5 };
const QUEST_FIELDS = { name: 1, startedBy: 2, finishedBy: 3, requiredLevel: 4, questLevel: 5, requiredRaces: 6, requiredClasses: 7, objectivesText: 8, objectives: 10, preQuestGroup: 12, preQuestSingle: 13, exclusiveTo: 16, zone: 17, requiredSkill: 18, requiredMinRep: 19 };
export const REPUTATION_TIER_NAMES = ["Hated", "Hostile", "Unfriendly", "Neutral", "Friendly", "Honored", "Revered", "Exalted"];
const CLASS_CATEGORIES: Record<number, string> = { [-61]: "Warlock", [-81]: "Warrior", [-82]: "Shaman", [-141]: "Paladin", [-161]: "Mage", [-162]: "Rogue", [-261]: "Hunter", [-262]: "Priest", [-263]: "Druid" };
const REPUTATION_TIER_FLOORS = [-42000, -6000, -3000, 0, 3000, 9000, 21000, 42000];
const MAX_CHAIN_LENGTH = 60;
const ALLIANCE_RACE_MASK = 1 + 4 + 8 + 64;
const HORDE_RACE_MASK = 2 + 16 + 32 + 128;
const MAX_DROP_SOURCES = 3;
const ITEM_NAME_FIELD = 1;
const ITEM_OBJECTIVES = 3;
const REGEX_SPECIALS = /[.*+?^${}()|[\]\\]/g;
const WORLD_DROP_THRESHOLD = 12;
const DUNGEON_ROW_PATTERN = /^\s*\[(\d+)\] = \{"((?:[^"\\]|\\.)+)",(?:\{([^}]*)\}|nil),\d+,\{\{(\d+),\s*([\d.]+),\s*([\d.]+)\}/gm;
const utf8Decoder = new TextDecoder("utf-8");

function readArgument(cursor: CborCursor, additional: number): number {
  if (additional < 24) {
    return additional;
  }
  if (additional === 24) {
    cursor.offset += 1;
    return cursor.view.getUint8(cursor.offset - 1);
  }
  if (additional === 25) {
    cursor.offset += 2;
    return cursor.view.getUint16(cursor.offset - 2);
  }
  if (additional === 26) {
    cursor.offset += 4;
    return cursor.view.getUint32(cursor.offset - 4);
  }
  cursor.offset += 8;
  return Number(cursor.view.getBigUint64(cursor.offset - 8));
}

function halfPrecisionFloat(bits: number): number {
  let sign = 1;
  if (bits & 0x8000) {
    sign = -1;
  }
  const exponent = (bits >> 10) & 0x1f;
  const fraction = bits & 0x3ff;
  if (exponent === 0) {
    return sign * Math.pow(2, -14) * (fraction / 1024);
  }
  if (exponent === 31) {
    if (fraction === 0) {
      return sign * Infinity;
    }
    return NaN;
  }
  return sign * Math.pow(2, exponent - 15) * (1 + fraction / 1024);
}

function readSimple(cursor: CborCursor, additional: number): CborValue {
  if (additional === 20) {
    return false;
  }
  if (additional === 21) {
    return true;
  }
  if (additional === 22 || additional === 23) {
    return null;
  }
  if (additional === 25) {
    cursor.offset += 2;
    return halfPrecisionFloat(cursor.view.getUint16(cursor.offset - 2));
  }
  if (additional === 26) {
    cursor.offset += 4;
    return cursor.view.getFloat32(cursor.offset - 4);
  }
  if (additional === 27) {
    cursor.offset += 8;
    return cursor.view.getFloat64(cursor.offset - 8);
  }
  throw new Error("Unsupported CBOR simple value " + additional);
}

function readValue(cursor: CborCursor): CborValue {
  const initial = cursor.view.getUint8(cursor.offset);
  cursor.offset += 1;
  const majorType = initial >> 5;
  const additional = initial & 31;
  if (majorType === 7) {
    return readSimple(cursor, additional);
  }
  const argument = readArgument(cursor, additional);
  if (majorType === 0) {
    return argument;
  }
  if (majorType === 1) {
    return -1 - argument;
  }
  if (majorType === 2 || majorType === 3) {
    const text = utf8Decoder.decode(cursor.bytes.subarray(cursor.offset, cursor.offset + argument));
    cursor.offset += argument;
    return text;
  }
  if (majorType === 4) {
    const list: CborValue[] = [];
    for (let index = 0; index < argument; index += 1) {
      list.push(readValue(cursor));
    }
    return list;
  }
  if (majorType === 5) {
    const map: CborMap = {};
    for (let index = 0; index < argument; index += 1) {
      const key = readValue(cursor);
      map[String(key)] = readValue(cursor);
    }
    return map;
  }
  throw new Error("Unsupported CBOR major type " + majorType);
}

export function decodeCbor(bytes: Uint8Array): CborValue {
  return readValue({ bytes: bytes, view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), offset: 0 });
}

function base64Bytes(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function isEntityKey(key: string): boolean {
  for (const prefix of ENTITY_PREFIXES) {
    if (key.startsWith(prefix)) {
      return true;
    }
  }
  return false;
}

function indexToc(text: string): { entries: Map<string, string>; version: string } {
  const entries = new Map<string, string>();
  let version = "";
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("## Version: ")) {
      version = line.slice("## Version: ".length).trim();
      continue;
    }
    if (!line.startsWith(KEY_PREFIX)) {
      continue;
    }
    const separator = line.indexOf(": ");
    if (separator === -1) {
      continue;
    }
    const key = line.slice(KEY_PREFIX.length, separator);
    if (isEntityKey(key)) {
      entries.set(key, line.slice(separator + 2).trim());
    }
  }
  return { entries: entries, version: version };
}

function rawTocValue(reader: QuestieReader, key: string): string | null {
  const value = reader.entries.get(key);
  if (value === undefined) {
    return null;
  }
  const chunkMatch = CHUNK_PATTERN.exec(value);
  if (chunkMatch === null) {
    return value;
  }
  let combined = "";
  for (let part = 1; part <= Number(chunkMatch[1]); part += 1) {
    const chunk = reader.entries.get(key + "-" + part);
    if (chunk === undefined) {
      return null;
    }
    combined += chunk;
  }
  return combined;
}

function decodedRecord(raw: string): CborValue | null {
  try {
    return decodeCbor(base64Bytes(raw));
  } catch {
    return null;
  }
}

function decodedTocValue(reader: QuestieReader, key: string): CborValue | null {
  const cached = reader.cache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const raw = rawTocValue(reader, key);
  let value: CborValue | null = null;
  if (raw !== null) {
    value = decodedRecord(raw);
  }
  reader.cache.set(key, value);
  return value;
}

function isMap(value: CborValue | null | undefined): value is CborMap {
  return value !== null && value !== undefined && typeof value === "object" && !Array.isArray(value);
}

function asList(value: CborValue | null | undefined): CborValue[] {
  if (Array.isArray(value)) {
    return value;
  }
  return [];
}

function asNumbers(value: CborValue | null | undefined): number[] {
  const numbers: number[] = [];
  for (const entry of asList(value)) {
    if (typeof entry === "number") {
      numbers.push(entry);
    }
  }
  return numbers;
}

function asNumber(value: CborValue | undefined): number {
  if (typeof value === "number") {
    return value;
  }
  return 0;
}

function asText(value: CborValue | undefined, fallback: string): string {
  if (typeof value === "string" && value !== "") {
    return value;
  }
  return fallback;
}

function asKeyedTable(value: CborValue | null): CborMap | null {
  if (isMap(value)) {
    return value;
  }
  if (!Array.isArray(value)) {
    return null;
  }
  const keyed: CborMap = {};
  for (let index = 0; index < value.length; index += 1) {
    keyed[index + 1] = value[index];
  }
  return keyed;
}

function entityScalars(reader: QuestieReader, entityType: string, entityId: number): CborMap {
  return asKeyedTable(decodedTocValue(reader, entityType + "-" + entityId + "-S")) || {};
}

function entityTable(reader: QuestieReader, entityType: string, entityId: number, fieldIndex: number): CborValue[] {
  return asList(decodedTocValue(reader, entityType + "-" + entityId + "-" + fieldIndex));
}

function entityFields(reader: QuestieReader, entityType: string, entityId: number, fieldIndex: number): CborMap {
  return asKeyedTable(decodedTocValue(reader, entityType + "-" + entityId + "-" + fieldIndex)) || {};
}

function zoneName(zones: Zones, zoneId: CborValue | undefined): string {
  if (typeof zoneId === "number" && zones[zoneId]) {
    return zones[zoneId];
  }
  return "";
}

function npcZoneName(reader: QuestieReader, zones: Zones, row: CborMap, npcId: number): string {
  const named = zoneName(zones, row[NPC_FIELDS.zone]);
  if (named !== "") {
    return named;
  }
  return zoneName(zones, reader.npcZones[npcId]);
}

function npcName(reader: QuestieReader, row: CborMap, npcId: number): string {
  return asText(row[NPC_FIELDS.name], reader.npcNames[npcId] || "");
}

function npcInfo(reader: QuestieReader, npcId: number): NpcInfo {
  const row = entityScalars(reader, "Npc", npcId);
  return {
    id: npcId,
    name: npcName(reader, row, npcId),
    title: asText(row[NPC_FIELDS.title], ""),
    minLevel: asNumber(row[NPC_FIELDS.minLevel]),
    maxLevel: asNumber(row[NPC_FIELDS.maxLevel]),
    rank: asNumber(row[NPC_FIELDS.rank]),
    friendlyTo: asText(row[NPC_FIELDS.friendlyTo], ""),
    factionTemplate: asNumber(row[NPC_FIELDS.factionTemplate])
  };
}

function questZone(zones: Zones, category: CborValue | undefined): string {
  return zoneName(zones, category) || CLASS_CATEGORIES[asNumber(category)] || "";
}

function questInfo(reader: QuestieReader, zones: Zones, questId: number): QuestieQuest {
  const row = entityScalars(reader, "Quest", questId);
  const raceMask = asNumber(row[QUEST_FIELDS.requiredRaces]);
  const races = raceMask % 256;
  let faction: string | null = null;
  if (races & ALLIANCE_RACE_MASK && !(races & HORDE_RACE_MASK)) {
    faction = "ALLIANCE";
  }
  if (races & HORDE_RACE_MASK && !(races & ALLIANCE_RACE_MASK)) {
    faction = "HORDE";
  }
  return {
    id: questId,
    name: asText(row[QUEST_FIELDS.name], ""),
    requiredLevel: asNumber(row[QUEST_FIELDS.requiredLevel]),
    questLevel: asNumber(row[QUEST_FIELDS.questLevel]),
    zone: questZone(zones, row[QUEST_FIELDS.zone]),
    faction: faction,
    classes: asNumber(row[QUEST_FIELDS.requiredClasses]),
    races: raceMask,
    exclusiveTo: asNumbers(entityTable(reader, "Quest", questId, QUEST_FIELDS.exclusiveTo)),
    requiredSkill: questSkill(asNumbers(entityTable(reader, "Quest", questId, QUEST_FIELDS.requiredSkill))),
    requiredReputation: questReputation(asNumbers(entityTable(reader, "Quest", questId, QUEST_FIELDS.requiredMinRep)))
  };
}

function questSkill(pair: number[]): { profession: string; level: number } | null {
  if (pair.length < 2) {
    return null;
  }
  const profession = professionOfSkillLine(pair[0]);
  if (profession === null) {
    return null;
  }
  return { profession: profession, level: pair[1] };
}

function reputationTierOfPoints(points: number): number {
  let tier = 0;
  for (let index = 0; index < REPUTATION_TIER_FLOORS.length; index += 1) {
    if (points >= REPUTATION_TIER_FLOORS[index]) {
      tier = index;
    }
  }
  return tier;
}

function questReputation(pair: number[]): { factionId: number; tier: number } | null {
  if (pair.length < 2) {
    return null;
  }
  return { factionId: pair[0], tier: reputationTierOfPoints(pair[1]) };
}

function compareDropSources(first: NpcInfo, second: NpcInfo): number {
  if (second.rank !== first.rank) {
    return second.rank - first.rank;
  }
  return first.maxLevel - second.maxLevel;
}

function vendorFaction(vendors: NpcInfo[]): string | null {
  const sides = new Set<string>();
  for (const vendor of vendors) {
    if (vendor.friendlyTo === "A") {
      sides.add("ALLIANCE");
    } else if (vendor.friendlyTo === "H") {
      sides.add("HORDE");
    } else {
      sides.add("BOTH");
    }
  }
  if (sides.size === 1 && !sides.has("BOTH")) {
    return sides.values().next().value || null;
  }
  return null;
}

function mappedPoints(rawPoints: CborValue | undefined): number[][] {
  const points: number[][] = [];
  for (const rawPoint of asList(rawPoints)) {
    const point = asNumbers(rawPoint);
    if (point.length >= 2 && point[0] >= 0) {
      points.push(point);
    }
  }
  return points;
}

function distanceToAll(point: number[], points: number[][]): number {
  let total = 0;
  for (const other of points) {
    total += Math.hypot(point[0] - other[0], point[1] - other[1]);
  }
  return total;
}

function mostCentralPoint(points: number[][]): number[] | null {
  let central: number[] | null = null;
  let shortest = Infinity;
  for (const point of points) {
    const distance = distanceToAll(point, points);
    if (distance < shortest) {
      central = point;
      shortest = distance;
    }
  }
  return central;
}

function centralSpawn(rawSpawns: CborValue | null, preferredZoneId: CborValue | undefined, zones: Zones): { zone: string; x: number | null; y: number | null } | null {
  const spawns = asKeyedTable(rawSpawns);
  if (spawns === null) {
    return null;
  }
  const zoneIds = Object.keys(spawns);
  if (zoneIds.length === 0) {
    return null;
  }
  let zoneId = zoneIds[0];
  if (typeof preferredZoneId === "number" && spawns[preferredZoneId] !== undefined) {
    zoneId = String(preferredZoneId);
  }
  const central = mostCentralPoint(mappedPoints(spawns[zoneId]));
  if (central === null) {
    return { zone: zoneName(zones, Number(zoneId)), x: null, y: null };
  }
  return { zone: zoneName(zones, Number(zoneId)), x: central[0], y: central[1] };
}

function placeAt(kind: string, name: string, title: string, spawn: { zone: string; x: number | null; y: number | null } | null, fallbackZone: string): Place {
  const place: Place = { kind: kind, name: name, title: title, zone: fallbackZone, x: null, y: null };
  if (spawn !== null) {
    place.zone = spawn.zone || fallbackZone;
    place.x = spawn.x;
    place.y = spawn.y;
  }
  return place;
}

function npcLocation(reader: QuestieReader, zones: Zones, npcId: number): Place {
  const known = reader.npcPlaces.get(npcId);
  if (known !== undefined) {
    return known;
  }
  const row = entityScalars(reader, "Npc", npcId);
  const spawn = centralSpawn(decodedTocValue(reader, "Npc-" + npcId + "-" + NPC_FIELDS.spawns), row[NPC_FIELDS.zone], zones);
  const place = placeAt("npc", npcName(reader, row, npcId), asText(row[NPC_FIELDS.title], ""), spawn, npcZoneName(reader, zones, row, npcId));
  reader.npcPlaces.set(npcId, place);
  return place;
}

function objectLocation(reader: QuestieReader, zones: Zones, objectId: number): Place {
  const row = entityScalars(reader, "Object", objectId);
  const spawn = centralSpawn(decodedTocValue(reader, "Object-" + objectId + "-" + OBJECT_FIELDS.spawns), row[OBJECT_FIELDS.zone], zones);
  return placeAt("object", asText(row[OBJECT_FIELDS.name], "Object"), "", spawn, zoneName(zones, row[OBJECT_FIELDS.zone]));
}

function dropSource(reader: QuestieReader, zones: Zones, drop: NpcInfo): ItemSource {
  const place = npcLocation(reader, zones, drop.id);
  return { type: "drop", npcId: drop.id, npc: drop.name, zone: place.zone, x: place.x, y: place.y, minLevel: drop.minLevel, maxLevel: drop.maxLevel, rank: drop.rank, friendlyTo: drop.friendlyTo };
}

function isRepeatedPlace(source: ItemSource, listed: ItemSource[]): boolean {
  return !source.npc && listed.some(function isNamelessThere(other) {
    return !other.npc && other.zone === source.zone;
  });
}

function dropSources(reader: QuestieReader, zones: Zones, drops: NpcInfo[]): ItemSource[] {
  const sources: ItemSource[] = [];
  for (const drop of drops) {
    if (sources.length === MAX_DROP_SOURCES) {
      break;
    }
    const source = dropSource(reader, zones, drop);
    if (!isRepeatedPlace(source, sources)) {
      sources.push(source);
    }
  }
  if (drops.length > sources.length) {
    sources.push({ type: "more-drops", count: drops.length - sources.length });
  }
  return sources;
}

function confirmedBoss(reader: QuestieReader, itemId: number, questieNpcIds: number[]): BossDrops | undefined {
  if (questieNpcIds.length > 0) {
    return undefined;
  }
  return reader.bossDrops.find(function dropsItem(boss) {
    return boss.items.includes(itemId);
  });
}

function bossSource(reader: QuestieReader, zones: Zones, boss: BossDrops): ItemSource {
  return dropSource(reader, zones, Object.assign(npcInfo(reader, boss.npcId), { name: boss.name }));
}

function itemDetails(reader: QuestieReader, zones: Zones, itemId: number): QuestieItemDetail {
  const sources: ItemSource[] = [];
  const vendors: NpcInfo[] = [];
  for (const npcId of asNumbers(entityTable(reader, "Item", itemId, ITEM_FIELDS.vendors))) {
    const vendor = npcInfo(reader, npcId);
    const place = npcLocation(reader, zones, npcId);
    vendors.push(vendor);
    sources.push({ type: "vendor", npcId: npcId, npc: vendor.name, title: vendor.title, zone: place.zone, x: place.x, y: place.y, friendlyTo: vendor.friendlyTo, factionTemplate: vendor.factionTemplate });
  }
  const dropNpcIds = asNumbers(entityTable(reader, "Item", itemId, ITEM_FIELDS.npcDrops));
  if (dropNpcIds.length > WORLD_DROP_THRESHOLD) {
    sources.push({ type: "world-drop", count: dropNpcIds.length });
  } else {
    const drops: NpcInfo[] = [];
    for (const npcId of dropNpcIds) {
      drops.push(npcInfo(reader, npcId));
    }
    sources.push(...dropSources(reader, zones, drops.sort(compareDropSources)));
  }
  const boss = confirmedBoss(reader, itemId, dropNpcIds);
  if (boss !== undefined) {
    sources.push(bossSource(reader, zones, boss));
  }
  for (const objectId of asNumbers(entityTable(reader, "Item", itemId, ITEM_FIELDS.objectDrops)).slice(0, MAX_DROP_SOURCES)) {
    const row = entityScalars(reader, "Object", objectId);
    const name = asText(row[OBJECT_FIELDS.name], "Container");
    if (name !== boss?.name) {
      sources.push({ type: "object", name: name, zone: zoneName(zones, row[OBJECT_FIELDS.zone]) });
    }
  }
  const quests: QuestieQuest[] = [];
  for (const questId of asNumbers(entityTable(reader, "Item", itemId, ITEM_FIELDS.questRewards))) {
    quests.push(questInfo(reader, zones, questId));
  }
  return { sources: sources, quests: quests, vendorFaction: vendorFaction(vendors) };
}

function giverOfSide(reader: QuestieReader, npcIds: number[], factionLetter: string): number | undefined {
  const ownGiver = npcIds.find(function givesToSide(npcId) {
    const friendlyTo = npcInfo(reader, npcId).friendlyTo;
    return friendlyTo === "" || friendlyTo.includes(factionLetter);
  });
  return ownGiver || npcIds[0];
}

function questStarter(reader: QuestieReader, zones: Zones, questId: number, factionLetter: string): Place | null {
  const startedBy = entityFields(reader, "Quest", questId, QUEST_FIELDS.startedBy);
  const giver = giverOfSide(reader, asNumbers(startedBy[1]), factionLetter);
  if (giver !== undefined) {
    return npcLocation(reader, zones, giver);
  }
  const objects = asNumbers(startedBy[2]);
  if (objects.length > 0) {
    return objectLocation(reader, zones, objects[0]);
  }
  const items = asNumbers(startedBy[3]);
  if (items.length > 0) {
    const item = entityScalars(reader, "Item", items[0]);
    return { kind: "item", name: asText(item[ITEM_NAME_FIELD], "an item"), title: "", zone: "", x: null, y: null };
  }
  return null;
}

function firstIdsOf(entries: CborValue | undefined): number[] {
  const ids: number[] = [];
  for (const entry of asList(entries)) {
    const id = (asKeyedTable(entry) || {})[1];
    if (typeof id === "number") {
      ids.push(id);
    }
  }
  return ids;
}

function creatureSpawns(creatureId: number): QuestSpawns {
  return { creatureIds: [creatureId], objectIds: [] };
}

function objectSpawns(objectId: number): QuestSpawns {
  return { creatureIds: [], objectIds: [objectId] };
}

function namePattern(itemName: string): string {
  const escaped = itemName.toLowerCase().replace(REGEX_SPECIALS, "\\$&");
  if (escaped.endsWith("y")) {
    return escaped.slice(0, -1) + "(?:y|ies)";
  }
  return escaped + "(?:e?s)?";
}

const UNIT_WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const TEEN_WORDS = ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TEN_WORDS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const NUMBER_WORDS: Record<string, number> = { dozen: 12, hundred: 100 };
const AMOUNT_PATTERN = "\\d+|(?:" + TEN_WORDS.join("|") + ")(?:[\\s-](?:" + UNIT_WORDS.join("|") + "))?|" + TEEN_WORDS.join("|") + "|" + UNIT_WORDS.join("|") + "|an?\\s+(?:dozen|hundred)|an?|some|the";

function addNumberWords(words: string[], first: number, step: number): void {
  words.forEach(function addNumberWord(word, index) {
    NUMBER_WORDS[word] = first + index * step;
  });
}

addNumberWords(UNIT_WORDS, 1, 1);
addNumberWords(TEEN_WORDS, 10, 1);
addNumberWords(TEN_WORDS, 20, 10);

function amountOf(words: string): number {
  const amount = Number(words);
  if (Number.isInteger(amount) && amount > 0) {
    return amount;
  }
  let total = 0;
  for (const word of words.split(/[\s-]+/)) {
    total += NUMBER_WORDS[word] || 0;
  }
  return Math.max(total, 1);
}

export function objectiveItemCount(text: string, itemName: string): number | null {
  if (itemName === "") {
    return null;
  }
  const lower = text.toLowerCase();
  const name = namePattern(itemName);
  const counted = new RegExp("(?<![a-z])(" + AMOUNT_PATTERN + ")\\s+(?:[a-z]+\\s+of\\s+)?" + name + "(?![a-z])").exec(lower);
  if (counted !== null) {
    return amountOf(counted[1]);
  }
  if (new RegExp("(?<![a-z])" + name + "(?![a-z])").test(lower)) {
    return 1;
  }
  return null;
}

function texts(values: CborValue[]): string[] {
  const found: string[] = [];
  for (const value of values) {
    if (typeof value === "string") {
      found.push(value);
    }
  }
  return found;
}

export function questRequiredItems(details: QuestieDetails, questId: number): QuestItem[] {
  const itemIds = firstIdsOf(entityFields(details.reader, "Quest", questId, QUEST_FIELDS.objectives)[ITEM_OBJECTIVES]);
  if (itemIds.length === 0) {
    return [];
  }
  const text = texts(entityTable(details.reader, "Quest", questId, QUEST_FIELDS.objectivesText)).join(" ");
  const items: QuestItem[] = [];
  for (const itemId of itemIds) {
    if (asNumbers(entityTable(details.reader, "Item", itemId, ITEM_FIELDS.npcDrops)).length > 0) {
      continue;
    }
    const count = objectiveItemCount(text, asText(entityScalars(details.reader, "Item", itemId)[ITEM_NAME_FIELD], ""));
    if (count !== null) {
      items.push({ itemId: itemId, count: count });
    }
  }
  return items;
}

function itemSpawns(details: QuestieDetails, itemId: number): QuestSpawns {
  return { creatureIds: asNumbers(entityTable(details.reader, "Item", itemId, ITEM_FIELDS.npcDrops)), objectIds: asNumbers(entityTable(details.reader, "Item", itemId, ITEM_FIELDS.objectDrops)) };
}

function questObjectiveSpawns(details: QuestieDetails, questId: number): QuestSpawns[] {
  const objectives = entityFields(details.reader, "Quest", questId, QUEST_FIELDS.objectives);
  const spawns = firstIdsOf(objectives[1]).map(creatureSpawns).concat(firstIdsOf(objectives[2]).map(objectSpawns));
  for (const itemId of firstIdsOf(objectives[ITEM_OBJECTIVES])) {
    spawns.push(itemSpawns(details, itemId));
  }
  return spawns;
}

function giverSpawns(details: QuestieDetails, questId: number, fieldIndex: number): QuestSpawns {
  const givers = entityFields(details.reader, "Quest", questId, fieldIndex);
  const spawns: QuestSpawns = { creatureIds: asNumbers(givers[1]), objectIds: asNumbers(givers[2]) };
  for (const itemId of asNumbers(givers[3])) {
    const dropped = itemSpawns(details, itemId);
    spawns.creatureIds.push(...dropped.creatureIds);
    spawns.objectIds.push(...dropped.objectIds);
  }
  return spawns;
}

export function questSpawnSets(details: QuestieDetails, questId: number): QuestSpawnSets {
  return {
    objectives: questObjectiveSpawns(details, questId),
    givers: [giverSpawns(details, questId, QUEST_FIELDS.startedBy), giverSpawns(details, questId, QUEST_FIELDS.finishedBy)]
  };
}

function zonesOfSpawns(details: QuestieDetails, quest: QuestieQuest, spawns: QuestSpawns): string[] {
  const creatureZones = spawns.creatureIds.map(function zoneOfCreature(creatureId) {
    return npcLocation(details.reader, details.zones, creatureId).zone || quest.zone;
  });
  return creatureZones.concat(spawns.objectIds.map(function zoneOfObject(objectId) {
    return objectLocation(details.reader, details.zones, objectId).zone || quest.zone;
  }));
}

function zonesOnlyInside(details: QuestieDetails, quest: QuestieQuest, spawnSets: QuestSpawns[], isInside: (zone: string) => boolean): string[][] {
  const inside: string[][] = [];
  for (const spawns of spawnSets) {
    const zones = zonesOfSpawns(details, quest, spawns);
    if (zones.length > 0 && zones.every(isInside)) {
      inside.push(zones);
    }
  }
  return inside;
}

export function zonesLedInto(details: QuestieDetails, quest: QuestieQuest, isInside: (zone: string) => boolean): string[][] {
  const spawnSets = questSpawnSets(details, quest.id);
  return zonesOnlyInside(details, quest, spawnSets.objectives.concat(spawnSets.givers), isInside);
}

export function zonesHandedInInside(details: QuestieDetails, quest: QuestieQuest, isInside: (zone: string) => boolean): string[][] {
  return zonesOnlyInside(details, quest, [giverSpawns(details, quest.id, QUEST_FIELDS.finishedBy)], isInside);
}

function prerequisitesOf(reader: QuestieReader, questId: number): QuestPrerequisites {
  return {
    group: asNumbers(entityTable(reader, "Quest", questId, QUEST_FIELDS.preQuestGroup)),
    eitherOr: asNumbers(entityTable(reader, "Quest", questId, QUEST_FIELDS.preQuestSingle))
  };
}

function allPrerequisites(reader: QuestieReader, questId: number): number[] {
  const prerequisites = prerequisitesOf(reader, questId);
  return prerequisites.group.concat(prerequisites.eitherOr);
}

function collectChain(reader: QuestieReader, questId: number, ordered: number[], visiting: Set<number>): void {
  if (visiting.has(questId) || ordered.length >= MAX_CHAIN_LENGTH) {
    return;
  }
  visiting.add(questId);
  for (const prerequisite of allPrerequisites(reader, questId)) {
    collectChain(reader, prerequisite, ordered, visiting);
  }
  if (ordered.indexOf(questId) === -1) {
    ordered.push(questId);
  }
}

export function trainersById(details: QuestieDetails, npcIds: number[]): Trainer[] {
  const trainers: Trainer[] = [];
  for (const npcId of npcIds) {
    const row = asKeyedTable(decodedTocValue(details.reader, "Npc-" + npcId + "-S"));
    if (row === null) {
      continue;
    }
    trainers.push(Object.assign({}, npcLocation(details.reader, details.zones, npcId), { npcId: npcId, friendlyTo: asText(row[NPC_FIELDS.friendlyTo], "") }));
  }
  return trainers;
}

export function questStarterFor(details: QuestieDetails, questId: number, factionLetter: string): Place | null {
  if (!details.starterCache) {
    details.starterCache = new Map();
  }
  const key = factionLetter + questId;
  let starter = details.starterCache.get(key);
  if (starter === undefined) {
    starter = questStarter(details.reader, details.zones, questId, factionLetter);
    details.starterCache.set(key, starter);
  }
  return starter;
}

function questieDungeons(text: string): QuestieDungeon[] {
  const dungeons: QuestieDungeon[] = [];
  for (const row of text.matchAll(DUNGEON_ROW_PATTERN)) {
    const areaIds = [row[1]].concat((row[3] || "").match(/\d+/g) || []);
    dungeons.push({ areaIds: areaIds.map(Number), name: row[2].replace(/\\(.)/g, "$1"), zoneId: Number(row[4]), x: Number(row[5]), y: Number(row[6]) });
  }
  return dungeons;
}

export function parseDungeonEntrances(text: string, zones: Zones): Record<string, { zone: string; x: number; y: number }> {
  const entrances: Record<string, { zone: string; x: number; y: number }> = {};
  for (const dungeon of questieDungeons(text)) {
    const entrance = { zone: zoneName(zones, dungeon.zoneId), x: dungeon.x, y: dungeon.y };
    entrances[dungeon.name] = entrances[dungeon.name] || entrance;
    for (const areaId of dungeon.areaIds) {
      if (zones[areaId] !== undefined) {
        entrances[zones[areaId]] = entrance;
      }
    }
  }
  return entrances;
}

export function withDungeonAreas(zones: Zones, text: string): Zones {
  const known = new Set(Object.values(zones));
  const areas: Zones = {};
  for (const dungeon of questieDungeons(text)) {
    if (known.has(dungeon.name)) {
      for (const areaId of dungeon.areaIds) {
        areas[areaId] = dungeon.name;
      }
    }
  }
  return Object.assign(areas, zones);
}

export function questChain(details: QuestieDetails, questId: number, factionLetter: string): ChainStep[] {
  const ordered: number[] = [];
  collectChain(details.reader, questId, ordered, new Set());
  const steps: ChainStep[] = [];
  for (const chainQuestId of ordered) {
    const prerequisites = prerequisitesOf(details.reader, chainQuestId);
    steps.push(Object.assign(questInfo(details.reader, details.zones, chainQuestId), {
      starter: questStarterFor(details, chainQuestId, factionLetter),
      requiresAll: prerequisites.group,
      requiresAny: prerequisites.eitherOr
    }));
  }
  return steps;
}

export function buildQuestieDetails(text: string, itemIds: number[], zones: Zones, questIds: number[], npcZones?: Record<string, number>, bossDrops?: BossDrops[], npcNames?: Record<string, string>): QuestieDetails {
  const index = indexToc(text);
  if (index.entries.size === 0) {
    throw new Error("QuestieDB holds no records the planner can read.");
  }
  const reader: QuestieReader = { entries: index.entries, cache: new Map(), npcPlaces: new Map(), npcZones: npcZones || {}, npcNames: npcNames || {}, bossDrops: bossDrops || [] };
  const items: Record<string, QuestieItemDetail> = {};
  for (const itemId of itemIds) {
    const itemDetail = itemDetails(reader, zones, itemId);
    if (itemDetail.sources.length > 0 || itemDetail.quests.length > 0) {
      items[itemId] = itemDetail;
    }
  }
  const quests: Record<string, QuestieQuest> = {};
  for (const questId of questIds || []) {
    if (index.entries.has("Quest-" + questId + "-S")) {
      quests[questId] = questInfo(reader, zones, questId);
    }
  }
  return { version: index.version, items: items, quests: quests, reader: reader, zones: zones };
}

export function isPartnerDone(exclusiveTo: number[], completed: Set<number>): boolean {
  for (const questId of exclusiveTo) {
    if (completed.has(questId)) {
      return true;
    }
  }
  return false;
}

function isGroupPrerequisiteMet(questId: number, completed: Set<number>, stepsById: Map<number, ChainStep>): boolean {
  const step = stepsById.get(questId);
  return completed.has(questId) || step === undefined || isPartnerDone(step.exclusiveTo, completed);
}

function isStepUnlocked(step: ChainStep, completed: Set<number>, stepsById: Map<number, ChainStep>): boolean {
  for (const questId of step.requiresAll) {
    if (!isGroupPrerequisiteMet(questId, completed, stepsById)) {
      return false;
    }
  }
  if (step.requiresAny.length === 0) {
    return true;
  }
  let anyInChain = false;
  for (const questId of step.requiresAny) {
    if (completed.has(questId)) {
      return true;
    }
    anyInChain = anyInChain || stepsById.has(questId);
  }
  return !anyInChain;
}

export function availableStepsAfter(steps: ChainStep[], completed: Set<number>, unlocked: Set<number>): ChainStep[] {
  const stepsById = new Map<number, ChainStep>();
  for (const step of steps) {
    stepsById.set(step.id, step);
  }
  const available: ChainStep[] = [];
  for (const step of steps) {
    if (!completed.has(step.id) && !isPartnerDone(step.exclusiveTo, completed) && isStepUnlocked(step, unlocked, stepsById)) {
      available.push(step);
    }
  }
  return available;
}

export function availableSteps(steps: ChainStep[], completed: Set<number>): ChainStep[] {
  return availableStepsAfter(steps, completed, completed);
}

export function allowsRace(races: number, raceId: number | undefined): boolean {
  if (!races || raceId === undefined) {
    return true;
  }
  const bit = (window.FOREVER_RACE_BITS || {})[String(raceId)];
  if (bit === undefined) {
    return true;
  }
  return Math.floor(races / bit) % 2 === 1;
}

export function questById(details: QuestieDetails, questId: number): QuestieQuest {
  return details.quests[questId] || questInfo(details.reader, details.zones, questId);
}

export function questPrerequisitesOf(details: QuestieDetails, questId: number): QuestPrerequisites {
  return prerequisitesOf(details.reader, questId);
}
