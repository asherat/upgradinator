import { markRaw } from "vue";
import "./legacy.ts";
import { isLuaTable, listOf, parseLuaValue, tableOf } from "./lua.ts";
import type { LuaTable, LuaValue } from "./lua.ts";
import { itemOfCopy } from "./enchants.ts";
import { detectOffTalentSpecs, detectTalentHit, detectTalentPoints, detectTalentSpecs, weaponTypeOf } from "./scoring.ts";
import { itemById } from "./item-catalog.ts";
import { professionOfSkillLine } from "./skill-lines.ts";
import { STORAGE_KEYS, characterSlug, findCharacter, forgetStorage, readStorage, saveSettings, state, writeStorage } from "./state.ts";
import type { GearByPlace, GearCopy, Inventory, InventoryCharacter, InventoryPlace } from "./crafting-plan.ts";
import type { FileContents } from "./wow-folder.ts";
import type { Equipment, Item, QuestLogEntry, Snapshot, TalentGroup, TalentHit, TalentSpecializations, TalentTreePoints } from "./types.ts";

export const ADDON_FOLDER = "Upgradinator";
export const ADDON_SAVED_VARIABLES_FILE = "Upgradinator.lua";

const ITEM_LINK = /\|Hitem:([^|]*)\|h\[([^\]]*)\]/;
const LINK_QUALITY = /\|cnIQ(\d)/;
const QUALITY_NAMES = ["POOR", "COMMON", "UNCOMMON", "RARE", "EPIC", "LEGENDARY", "ARTIFACT", "HEIRLOOM"];
const ENCHANT_FIELD = 1;
const BONUS_COUNT_FIELD = 12;
const GAME_STAT_PREFIX = "ITEM_MOD_";
const GAME_STAT_SUFFIX = "_SHORT";
const GAME_ARMOR_STAT = "RESISTANCE0_NAME";
const WEAPON_DPS_STAT = "DAMAGE_PER_SECOND";
const SCHOOL_DAMAGE_STAT = /^(ARCANE|FIRE|FROST|HOLY|NATURE|PHYSICAL|SHADOW)_DAMAGE_DONE$/;
const EQUIP_LOCATION_PREFIX = "INVTYPE_";
const EQUIP_LOCATION_SLOTS: Record<string, string> = { INVTYPE_2HWEAPON: "TWOHWEAPON" };
const PORTRAIT_HOST = "https://render.worldofwarcraft.com/forever-eu";
const ADDON_VERSION_PATTERN = /\["addonVersion"\]\s*=\s*"([^"]*)"/;
export const NEWEST_ADDON_VERSION = "1.0.0";
const PERKS_BY_NODE: Record<string, string> = { "110286": "Bartering", "110290": "Working Overtime" };
const CLASS_NAMES: Record<string, string> = { DRUID: "Druid", HUNTER: "Hunter", MAGE: "Mage", PALADIN: "Paladin", PRIEST: "Priest", ROGUE: "Rogue", SHAMAN: "Shaman", WARLOCK: "Warlock", WARRIOR: "Warrior" };
const PORTRAIT_FOLDERS = 256;

export interface AddonCharacter {
  slug: string;
  displayName: string;
  savedAt: number;
  writtenAt?: number;
  record: LuaTable;
  perks: Record<string, number> | null;
  addonVersion: string;
}

export interface ItemLink extends GearCopy {
  itemId: number;
  name: string;
  quality: string;
}

function numberOf(value: LuaValue | undefined): number {
  if (typeof value === "number") {
    return value;
  }
  return 0;
}

function textOf(value: LuaValue | undefined): string {
  if (typeof value === "string") {
    return value;
  }
  return "";
}

function numbersOf(value: LuaValue | undefined): number[] {
  const numbers: number[] = [];
  for (const entry of listOf(value)) {
    if (typeof entry === "number") {
      numbers.push(entry);
    }
  }
  return numbers;
}

function displayNameOf(name: string, surname: string): string {
  if (surname === "") {
    return name;
  }
  return name + " " + surname;
}

function legacyPerkRanks(record: LuaTable): Record<string, number> | null {
  if (!isLuaTable(record.legacy)) {
    return null;
  }
  const ranks: Record<string, number> = {};
  const perks = tableOf(record.legacy.perks);
  for (const key of Object.keys(perks)) {
    const perk = tableOf(perks[key]);
    const name = PERKS_BY_NODE[key] || textOf(perk.name);
    if (name !== "") {
      ranks[name] = numberOf(perk.rank);
    }
  }
  return ranks;
}

function versionParts(version: string): number[] {
  return version.split(".").map(function partOf(part) {
    return Number(part) || 0;
  });
}

export function isOlderVersion(version: string, than: string): boolean {
  const mine = versionParts(version);
  const other = versionParts(than);
  for (let index = 0; index < Math.max(mine.length, other.length); index += 1) {
    const difference = (mine[index] || 0) - (other[index] || 0);
    if (difference !== 0) {
      return difference < 0;
    }
  }
  return false;
}

function savedAddonVersion(text: string): string {
  const match = ADDON_VERSION_PATTERN.exec(text);
  if (match === null) {
    return "";
  }
  return match[1];
}

function lastWrittenAt(character: AddonCharacter): number {
  return character.writtenAt || character.savedAt;
}

export function installedAddonVersion(characters: AddonCharacter[]): string | null {
  let latest: AddonCharacter | null = null;
  for (const character of characters) {
    if (latest === null || lastWrittenAt(character) > lastWrittenAt(latest)) {
      latest = character;
    }
  }
  if (latest === null) {
    return null;
  }
  return latest.addonVersion;
}

export interface SaveReading {
  characters: AddonCharacter[];
  unreadable: number;
}

function writtenSave(text: string, writtenAt: number): AddonCharacter[] {
  if (text.indexOf("{") === -1) {
    throw new Error("The save is empty.");
  }
  return parseAddonSave(text).map(function withWriteTime(character) {
    return Object.assign(character, { writtenAt: writtenAt });
  });
}

export function readAddonSaves(files: FileContents[]): SaveReading {
  let characters: AddonCharacter[] = [];
  let unreadable = 0;
  for (const file of files) {
    try {
      characters = characters.concat(writtenSave(file.text, file.modifiedAt));
    } catch {
      unreadable += 1;
    }
  }
  return { characters: newestAddonCharacters(characters), unreadable: unreadable };
}

function unstampedSave(text: string): FileContents {
  return { text: text, modifiedAt: 0 };
}

export function charactersFromSaves(texts: string[]): AddonCharacter[] {
  return readAddonSaves(texts.map(unstampedSave)).characters;
}

export function withEarlierCharacters(read: AddonCharacter[], earlier: AddonCharacter[]): AddonCharacter[] {
  const readSlugs = new Set(read.map(function slugOf(character) {
    return character.slug;
  }));
  return read.concat(earlier.filter(function isMissing(character) {
    return !readSlugs.has(character.slug);
  }));
}

export function parseAddonSave(text: string): AddonCharacter[] {
  const start = text.indexOf("{");
  if (start === -1) {
    return [];
  }
  const database = tableOf(parseLuaValue(text.slice(start)));
  const addonVersion = savedAddonVersion(text);
  const characters: AddonCharacter[] = [];
  const records = tableOf(database.characters);
  for (const key of Object.keys(records)) {
    const record = tableOf(records[key]);
    const identity = tableOf(record.character);
    const name = textOf(identity.name);
    if (name === "" || numberOf(record.level) < 1) {
      continue;
    }
    const surname = textOf(identity.surname);
    characters.push({
      slug: characterSlug(name, surname),
      displayName: displayNameOf(name, surname),
      savedAt: numberOf(record.savedAt) * 1000,
      record: record,
      perks: legacyPerkRanks(record),
      addonVersion: addonVersion
    });
  }
  return characters;
}

export function parseItemLink(link: string): ItemLink | null {
  const match = ITEM_LINK.exec(link);
  if (match === null) {
    return null;
  }
  const fields = match[1].split(":");
  const itemId = Number(fields[0]);
  if (!(itemId > 0)) {
    return null;
  }
  const bonusIds: number[] = [];
  const bonusCount = Number(fields[BONUS_COUNT_FIELD]) || 0;
  for (let index = 1; index <= bonusCount; index += 1) {
    bonusIds.push(Number(fields[BONUS_COUNT_FIELD + index]));
  }
  let quality = "COMMON";
  const qualityMatch = LINK_QUALITY.exec(link);
  if (qualityMatch !== null && QUALITY_NAMES[Number(qualityMatch[1])]) {
    quality = QUALITY_NAMES[Number(qualityMatch[1])];
  }
  return { itemId: itemId, enchantId: Number(fields[ENCHANT_FIELD]) || 0, bonusIds: bonusIds, name: match[2], quality: quality };
}

function unknownItem(link: ItemLink): Item {
  return { id: link.itemId, name: link.name, quality: link.quality, armor: 0, slot: "", stats: {}, itemSubclass: "", effects: [] };
}

function plannerStatKey(gameKey: string): string | null {
  if (!gameKey.startsWith(GAME_STAT_PREFIX)) {
    return null;
  }
  let key = gameKey.slice(GAME_STAT_PREFIX.length);
  if (key.endsWith(GAME_STAT_SUFFIX)) {
    key = key.slice(0, key.length - GAME_STAT_SUFFIX.length);
  }
  if (SCHOOL_DAMAGE_STAT.test(key)) {
    return "BONUS_STAT_" + key;
  }
  return key;
}

function slotOfEquipLocation(equipLocation: string): string {
  if (EQUIP_LOCATION_SLOTS[equipLocation]) {
    return EQUIP_LOCATION_SLOTS[equipLocation];
  }
  return equipLocation.replace(EQUIP_LOCATION_PREFIX, "");
}

function detailedItem(link: ItemLink, details: LuaTable): Item {
  const item = unknownItem(link);
  item.name = textOf(details.name) || link.name;
  item.slot = slotOfEquipLocation(textOf(details.equipLocation));
  item.itemClass = textOf(details.itemType);
  item.itemSubclass = weaponTypeOf(textOf(details.itemSubType));
  const quality = QUALITY_NAMES[numberOf(details.quality)];
  if (typeof details.quality === "number" && quality) {
    item.quality = quality;
  }
  if (numberOf(details.itemLevel) > 0) {
    item.itemLevel = numberOf(details.itemLevel);
  }
  if (numberOf(details.requiredLevel) > 0) {
    item.requiredLevel = numberOf(details.requiredLevel);
  }
  const stats = tableOf(details.stats);
  for (const gameKey of Object.keys(stats)) {
    const amount = numberOf(stats[gameKey]);
    const key = plannerStatKey(gameKey);
    if (gameKey === GAME_ARMOR_STAT) {
      item.armor = amount;
    } else if (key === WEAPON_DPS_STAT) {
      item.weapon = { damagePerSecond: Math.round(amount * 100) / 100 };
    } else if (key !== null) {
      item.stats[key] = amount;
    }
  }
  return item;
}

function addonDetails(details: LuaTable, slotKey: string, linkText: string): LuaTable | null {
  const slotDetails = details[slotKey];
  if (isLuaTable(slotDetails) && textOf(slotDetails.link) === linkText) {
    return slotDetails;
  }
  return null;
}

function withIcon(item: Item, iconId: number): Item {
  if (iconId > 0) {
    return Object.assign({}, item, { icon: iconId });
  }
  return item;
}

function catalogItem(itemId: number): Item | null {
  if (!window.FOREVER_ITEMS) {
    return null;
  }
  return itemById(itemId);
}

function linkedItem(link: ItemLink, details: LuaTable | null): Item {
  const known = catalogItem(link.itemId);
  if (known !== null) {
    return known;
  }
  if (details !== null) {
    return detailedItem(link, details);
  }
  return unknownItem(link);
}

function equippedItem(linkText: string, iconId: number, details: LuaTable | null): Item | null {
  const link = parseItemLink(linkText);
  if (link === null) {
    return null;
  }
  return itemOfCopy(withIcon(linkedItem(link, details), iconId), link);
}

function equipmentOf(slots: LuaTable, icons: LuaTable, details: LuaTable): Equipment {
  const equipment: Equipment = {};
  for (const slotKey of Object.keys(slots)) {
    const linkText = textOf(slots[slotKey]);
    const item = equippedItem(linkText, numberOf(icons[slotKey]), addonDetails(details, slotKey, linkText));
    if (item !== null) {
      equipment[slotKey] = item;
    }
  }
  return equipment;
}

function talentHitOf(value: LuaValue | undefined): TalentHit | undefined {
  if (!isLuaTable(value)) {
    return undefined;
  }
  return { melee: numberOf(value.melee), spell: numberOf(value.spell) };
}

function talentSpecializations(className: string, talents: LuaTable): TalentSpecializations {
  const treeNames = window.GAME_RULES.talentTreeOrder[className] || [];
  const activeGroup = numberOf(talents.activeGroup);
  const groups: TalentGroup[] = [];
  const groupTables = tableOf(talents.groups);
  for (const groupKey of Object.keys(groupTables)) {
    const groupTable = tableOf(groupTables[groupKey]);
    const points = listOf(groupTable.points);
    const specializations: TalentTreePoints[] = [];
    for (let column = 0; column < treeNames.length; column += 1) {
      specializations.push({ specialization_name: treeNames[column], spent_points: numberOf(points[column]) });
    }
    groups.push({ is_active: Number(groupKey) === activeGroup, specializations: specializations, hit: talentHitOf(groupTable.hit) });
  }
  return { specialization_groups: groups };
}

function professionName(profession: LuaTable): string {
  return professionOfSkillLine(numberOf(profession.skillLineId)) || textOf(profession.name);
}

function professionsOf(value: LuaValue | undefined): Snapshot["professions"] {
  const professions: Snapshot["professions"] = [];
  for (const entry of listOf(value)) {
    const profession = tableOf(entry);
    if (professionName(profession) === "") {
      continue;
    }
    professions.push({ name: professionName(profession), skillPoints: numberOf(profession.skillPoints), maxSkillPoints: numberOf(profession.maxSkillPoints), recipeIds: numbersOf(profession.recipeIds) });
  }
  return professions;
}

function reputationTiers(value: LuaValue | undefined): Record<string, number> {
  const tiers: Record<string, number> = {};
  const factions = tableOf(value);
  for (const factionId of Object.keys(factions)) {
    const reaction = numberOf(tableOf(factions[factionId]).reaction);
    if (reaction > 0) {
      tiers[factionId] = reaction - 1;
    }
  }
  return tiers;
}

function questLogOf(value: LuaValue | undefined): QuestLogEntry[] {
  const quests: QuestLogEntry[] = [];
  for (const entry of listOf(value)) {
    const quest = tableOf(entry);
    const questId = numberOf(quest.questId);
    if (questId > 0) {
      quests.push({ questId: questId, complete: quest.complete === true });
    }
  }
  return quests;
}

function raceIdOf(identity: LuaTable): number | undefined {
  const raceId = numberOf(identity.raceId);
  if (raceId > 0) {
    return raceId;
  }
  return undefined;
}

function rulesetName(gameRules: LuaTable): string {
  if (gameRules.hardcore === true && gameRules.pvp === true) {
    return window.GAME_RULES.hardcorePvpRuleset;
  }
  if (gameRules.hardcore === true) {
    return window.GAME_RULES.hardcoreRuleset;
  }
  if (gameRules.roleplay === true && gameRules.pvp === true) {
    return window.GAME_RULES.rpPvpRuleset;
  }
  if (gameRules.roleplay === true) {
    return window.GAME_RULES.rpRuleset;
  }
  if (gameRules.pvp === true) {
    return window.GAME_RULES.pvpRuleset;
  }
  return window.GAME_RULES.normalRuleset;
}

function portraitUrl(guid: string): string | null {
  const parts = guid.split("-");
  const realmId = Number(parts[1]);
  const characterId = parseInt(parts[2], 16);
  if (parts.length !== 3 || parts[0] !== "Player" || !(realmId > 0) || !(characterId > 0)) {
    return null;
  }
  return PORTRAIT_HOST + "/character/" + realmId + "/" + (characterId % PORTRAIT_FOLDERS) + "/" + characterId + "-main-raw.png";
}

function moneyOf(value: LuaValue | undefined): number | null {
  if (typeof value === "number") {
    return value;
  }
  return null;
}

function classNameOf(identity: LuaTable): string {
  return CLASS_NAMES[textOf(identity.classFile)] || textOf(identity.className);
}

function factionOf(identity: LuaTable): string {
  return textOf(identity.factionGroup) || textOf(identity.factionName);
}

export function addonSnapshot(character: AddonCharacter): Snapshot {
  const record = character.record;
  const identity = tableOf(record.character);
  const className = classNameOf(identity);
  const specializations = talentSpecializations(className, tableOf(record.talents));
  return {
    lastLogout: character.savedAt,
    level: numberOf(record.level),
    className: className,
    raceName: textOf(identity.raceName),
    raceId: raceIdOf(identity),
    faction: factionOf(identity),
    factionType: textOf(identity.factionGroup).toUpperCase(),
    ruleset: rulesetName(tableOf(record.gameRules)),
    equipment: equipmentOf(tableOf(record.equipment), tableOf(record.equipmentIcons), tableOf(record.equipmentDetails)),
    professions: professionsOf(record.professions),
    render: portraitUrl(textOf(identity.guid)),
    talentSpecs: detectTalentSpecs(className, specializations),
    offTalentSpecs: detectOffTalentSpecs(className, specializations),
    talentHit: detectTalentHit(className, specializations),
    talentPoints: detectTalentPoints(className, specializations),
    reputations: reputationTiers(record.reputations),
    completedQuestIds: numbersOf(record.completedQuestIds),
    questLog: questLogOf(record.questLog),
    money: moneyOf(record.money),
    perks: character.perks || {},
    weaponSpells: weaponSpellsOf(record.weaponSpells)
  };
}

function weaponSpellsOf(value: LuaValue | undefined): number[] | undefined {
  if (value === undefined) {
    return undefined;
  }
  return numbersOf(value);
}

function itemCountsOf(value: LuaValue | undefined): Record<string, number> {
  const counts: Record<string, number> = {};
  const held = tableOf(value);
  for (const itemId of Object.keys(held)) {
    const count = numberOf(held[itemId]);
    if (count > 0) {
      counts[itemId] = count;
    }
  }
  return counts;
}

const GEAR_LINK_FIELDS: [InventoryPlace, string][] = [["bags", "bagLinks"], ["bank", "bankLinks"], ["mail", "mailLinks"]];
const UNBOUND_LINK_FIELDS: [InventoryPlace, string][] = [["bags", "bagUnboundLinks"], ["bank", "bankUnboundLinks"]];

function linkedCopies(links: LuaValue): GearCopy[] {
  const copies: GearCopy[] = [];
  for (const link of Object.values(tableOf(links))) {
    const parsed = parseItemLink(textOf(link));
    if (parsed !== null) {
      copies.push({ bonusIds: parsed.bonusIds, enchantId: parsed.enchantId });
    }
  }
  return copies;
}

function copiesByItem(value: LuaValue | undefined): Record<string, GearCopy[]> {
  const byItem: Record<string, GearCopy[]> = {};
  const links = tableOf(value);
  for (const itemId of Object.keys(links)) {
    byItem[itemId] = linkedCopies(links[itemId]);
  }
  return byItem;
}

function gearByPlace(record: LuaTable, fields: [InventoryPlace, string][]): GearByPlace {
  const gear: GearByPlace = {};
  for (const [place, field] of fields) {
    if (record[field] !== undefined) {
      gear[place] = copiesByItem(record[field]);
    }
  }
  return gear;
}

function inventoryProfessions(value: LuaValue | undefined): InventoryCharacter["professions"] {
  return listOf(value).map(function inventoryProfession(entry) {
    const profession = tableOf(entry);
    return { name: professionName(profession), recipeIds: numbersOf(profession.recipeIds) };
  });
}

function savesHoldings(character: AddonCharacter): boolean {
  return character.record.bags !== undefined || character.record.bank !== undefined || character.record.mail !== undefined;
}

function inventoryCharacterOf(character: AddonCharacter): InventoryCharacter {
  const record = character.record;
  const identity = tableOf(record.character);
  return {
    name: character.displayName,
    faction: factionOf(identity),
    ruleset: rulesetName(tableOf(record.gameRules)),
    bags: itemCountsOf(record.bags),
    bank: itemCountsOf(record.bank),
    mail: itemCountsOf(record.mail),
    gearCopies: gearByPlace(record, GEAR_LINK_FIELDS),
    unboundGear: gearByPlace(record, UNBOUND_LINK_FIELDS),
    money: numberOf(record.money),
    professions: inventoryProfessions(record.professions),
    classKey: textOf(identity.classFile),
    writtenAt: lastWrittenAt(character),
    mailReadAt: numberOf(record.mailReadAt) * 1000
  };
}

interface SentMail {
  to: string;
  at: number;
  items: Record<string, number>;
  copies: Record<string, GearCopy[]>;
}

function sentMailOf(character: AddonCharacter): SentMail[] {
  return listOf(character.record.sentMail).map(function sentMailEntry(value) {
    const entry = tableOf(value);
    return { to: textOf(entry.to), at: numberOf(entry.at), items: itemCountsOf(entry.items), copies: copiesByItem(entry.links) };
  });
}

export function firstNameOf(displayName: string): string {
  return displayName.split(" ")[0];
}

function recipientOf(name: string, characters: AddonCharacter[]): AddonCharacter | null {
  const typed = name.toLowerCase();
  for (const character of characters) {
    if (character.displayName.toLowerCase() === typed) {
      return character;
    }
  }
  const sameFirstName = characters.filter(function hasFirstName(character) {
    return firstNameOf(character.displayName).toLowerCase() === typed;
  });
  if (sameFirstName.length === 1) {
    return sameFirstName[0];
  }
  return null;
}

function addLetter(holder: InventoryCharacter, sent: SentMail): void {
  for (const itemId of Object.keys(sent.items)) {
    holder.mail[itemId] = (holder.mail[itemId] || 0) + sent.items[itemId];
  }
  const gear = holder.gearCopies || {};
  const copies = Object.assign({}, gear.mail);
  for (const itemId of Object.keys(sent.copies)) {
    copies[itemId] = (copies[itemId] || []).concat(sent.copies[itemId]);
  }
  holder.gearCopies = Object.assign(gear, { mail: copies });
}

function addMailOnItsWay(byName: Record<string, InventoryCharacter>, characters: AddonCharacter[]): void {
  for (const sender of characters) {
    for (const sent of sentMailOf(sender)) {
      const recipient = recipientOf(sent.to, characters);
      if (recipient === null || byName[recipient.displayName] === undefined || numberOf(recipient.record.mailReadAt) >= sent.at) {
        continue;
      }
      addLetter(byName[recipient.displayName], sent);
    }
  }
}

export function addonInventory(characters: AddonCharacter[] | null): Inventory | null {
  const holders = (characters || []).filter(savesHoldings);
  if (holders.length === 0) {
    return null;
  }
  const byName: Record<string, InventoryCharacter> = {};
  for (const character of holders) {
    if (!isRemovedSave(character)) {
      byName[character.displayName] = inventoryCharacterOf(character);
    }
  }
  addMailOnItsWay(byName, characters || []);
  return { characters: byName };
}

function newestAddonCharacters(characters: AddonCharacter[]): AddonCharacter[] {
  const newestBySlug: Record<string, AddonCharacter> = {};
  for (const character of characters) {
    const known = newestBySlug[character.slug];
    if (known === undefined || character.savedAt > known.savedAt) {
      newestBySlug[character.slug] = character;
    }
  }
  return Object.values(newestBySlug);
}

export function addonCharacterFor(slug: string): AddonCharacter | null {
  for (const character of state.addonCharacters || []) {
    if (character.slug === slug) {
      return character;
    }
  }
  return null;
}

function addMissingAddonCharacters(): void {
  let added = false;
  for (const character of state.addonCharacters as AddonCharacter[]) {
    if (findCharacter(character.slug) === null) {
      state.settings.characters.push({ slug: character.slug, displayName: character.displayName, hiddenItemIds: [] });
      added = true;
    }
  }
  if (state.settings.selectedCharacterSlug === null && state.settings.characters.length > 0) {
    state.settings.selectedCharacterSlug = state.settings.characters[0].slug;
    added = true;
  }
  if (added) {
    saveSettings();
  }
}

function selectListedCharacter(snapshots: Record<string, Snapshot>): void {
  const selected = state.settings.selectedCharacterSlug;
  if (selected !== null && snapshots[selected]) {
    return;
  }
  for (const character of state.settings.characters) {
    if (snapshots[character.slug]) {
      state.settings.selectedCharacterSlug = character.slug;
      saveSettings();
      return;
    }
  }
}

function isKeptSave(character: AddonCharacter): boolean {
  return !isRemovedSave(character);
}

export function keptAddonCharacters(): AddonCharacter[] {
  return (state.addonCharacters || []).filter(isKeptSave);
}

function isRemovedSave(character: AddonCharacter): boolean {
  const removed = state.settings.removedCharacters;
  return removed !== undefined && removed[character.slug] !== undefined && character.savedAt <= removed[character.slug];
}

function isStillRemoved(character: AddonCharacter): boolean {
  if (isRemovedSave(character)) {
    return true;
  }
  const removed = state.settings.removedCharacters;
  if (removed && removed[character.slug] !== undefined) {
    delete removed[character.slug];
    saveSettings();
  }
  return false;
}

export function applyAddonCharacters(): void {
  const active: Record<string, Snapshot> = {};
  if (state.addonCharacters !== null) {
    addMissingAddonCharacters();
    for (const character of state.addonCharacters) {
      if (!isStillRemoved(character)) {
        active[character.slug] = markRaw(addonSnapshot(character));
      }
    }
  }
  state.snapshots = active;
  selectListedCharacter(active);
}

export function rememberAddonCharacters(characters: AddonCharacter[] | null): void {
  state.addonCharacters = characters;
  if (characters === null) {
    forgetStorage(STORAGE_KEYS.addonCharacters);
  } else {
    writeStorage(STORAGE_KEYS.addonCharacters, characters);
  }
  applyAddonCharacters();
}

export function restoreAddonCharacters(): void {
  const stored = readStorage<AddonCharacter[] | null>(STORAGE_KEYS.addonCharacters, null);
  if (Array.isArray(stored) && stored.length > 0) {
    state.addonCharacters = stored;
  }
  applyAddonCharacters();
}
