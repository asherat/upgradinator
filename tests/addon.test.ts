import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { questieDetails, tsmPrices } from "./helpers/fixtures.ts";
import type { Character, Item, Snapshot } from "../web/src/types.ts";
import { NEWEST_ADDON_VERSION, installedAddonVersion, addonInventory, applyAddonCharacters, isOlderVersion, rememberAddonCharacters, restoreAddonCharacters, withEarlierCharacters } from "../web/src/addon.ts";
import { addonSnapshot, charactersFromSaves, parseAddonSave, parseItemLink, readAddonSaves } from "../web/src/addon-save.ts";
import { STORAGE_KEYS, barteringRankOf, findCharacter, listedCharacters, workingOvertimeRankOf } from "../web/src/state.ts";
import { includedInventoryCharacters } from "../web/src/ui/price-scope.ts";
import { characterListView, hideCharacter, importSettings, showCharacter } from "../web/src/ui/settings.ts";
import { usePageRedraw } from "../web/src/ui/page-redraw.ts";
import { addonNoticeView } from "../web/src/ui/addon-notice.ts";
import { setupStepsView } from "../web/src/ui/setup-steps.ts";
import { missingDataNotices, toolPageNotices } from "../web/src/ui/missing-data.ts";
import { useFolderScope } from "../web/src/folder-data.ts";
import { isPvpRuleset } from "../web/src/scoring.ts";
import { readFileSync } from "node:fs";

const SUFFIX_BOOTS_LINK = "|cnIQ2:|Hitem:100:8204:::::::28:1482::1:1:12720:1:28:5249:::::|h[Buccaneer's Boots]|h|r";

function savedFile(characters: string[][]): string {
  const lines = ["", "UpgradinatorDB = {", "[\"characters\"] = {"];
  for (const character of characters) {
    lines.push(...character);
  }
  lines.push("},", "[\"dataVersion\"] = 1,", "[\"addonVersion\"] = \"0.1.2\",", "}", "");
  return lines.join("\r\n");
}

function heroRecord(name: string, pvp: string): string[] {
  return [
    "[\"" + name + "-Hero\"] = {",
    "[\"savedAt\"] = 1795956253,",
    "[\"level\"] = 44,",
    "[\"character\"] = {",
    "[\"name\"] = \"" + name + "\",",
    "[\"surname\"] = \"Hero\",",
    "[\"guid\"] = \"Player-1234-0012D687\",",
    "[\"className\"] = \"Druid\",",
    "[\"classFile\"] = \"DRUID\",",
    "[\"raceName\"] = \"Tauren\",",
    "[\"factionGroup\"] = \"Horde\",",
    "[\"factionName\"] = \"Horde\",",
    "},",
    "[\"gameRules\"] = {",
    "[\"pvp\"] = " + pvp + ",",
    "},",
    "[\"equipment\"] = {",
    "[\"FEET\"] = \"" + SUFFIX_BOOTS_LINK + "\",",
    "[\"BACK\"] = \"|cnIQ2:|Hitem:200::::::::44:1484::1::1:28:5245:::::|h[Hawk Cloak]|h|r\",",
    "[\"SHIRT\"] = \"|cnIQ1:|Hitem:300::::::::44:1484::75:::::::|h[]|h|r\",",
    "},",
    "[\"equipmentIcons\"] = {",
    "[\"FEET\"] = 132539,",
    "},",
    "[\"talents\"] = {",
    "[\"activeGroup\"] = 1,",
    "[\"groups\"] = {",
    "{", "[\"points\"] = {", "4,", "31,", "0,", "},", "[\"hit\"] = {", "[\"melee\"] = 3,", "[\"spell\"] = 1,", "},", "},",
    "{", "[\"points\"] = {", "0,", "0,", "33,", "},", "},",
    "},",
    "},",
    "[\"professions\"] = {",
    "{", "[\"name\"] = \"Leatherworking\",", "[\"skillPoints\"] = 165,", "[\"maxSkillPoints\"] = 225,", "[\"recipeIds\"] = {", "2149,", "2152,", "},", "},",
    "},",
    "[\"reputations\"] = {",
    "[76] = {", "[\"reaction\"] = 6,", "[\"standing\"] = 11645,", "},",
    "},",
    "[\"legacy\"] = {", "[\"perks\"] = {", "[110450] = {", "[\"name\"] = \"Bartering\",", "[\"rank\"] = 2,", "},", "},", "},",
    "[\"completedQuestIds\"] = {", "2,", "25,", "},",
    "[\"questLog\"] = {",
    "{", "[\"questId\"] = 624,", "[\"complete\"] = true,", "},",
    "{", "[\"questId\"] = 609,", "[\"complete\"] = false,", "},",
    "},",
    "},"
  ];
}

const CATALOG: Item[] = [
  { id: 100, name: "Buccaneer's Boots", quality: "UNCOMMON", slot: "FEET", itemSubclass: "Cloth", armor: 50, stats: {}, effects: [], randomSuffixes: [{ bonusId: 12720, name: "of the Owl", stats: { INTELLECT: 4, SPIRIT: 4 } }] }
];

function worn(snapshot: Snapshot, slot: string): Item {
  const item = snapshot.equipment[slot];
  assert.ok(item);
  return item;
}

test("reads item links with their enchant, random suffix bonus IDs and quality", function readsItemLinksWithTheir() {
  assert.deepEqual(parseItemLink(SUFFIX_BOOTS_LINK), { itemId: 100, enchantId: 8204, bonusIds: [12720], name: "Buccaneer's Boots", quality: "UNCOMMON" });
  assert.deepEqual(parseItemLink("|cnIQ1:|Hitem:300::::::::44:1484::75:::::::|h[]|h|r"), { itemId: 300, enchantId: 0, bonusIds: [], name: "", quality: "COMMON" });
  assert.equal(parseItemLink("not a link"), null);
});

test("reads the characters of a CRLF saved variables file", function readsTheCharactersOfA() {
  const characters = parseAddonSave(savedFile([heroRecord("Test", "true")]));
  assert.equal(characters.length, 1);
  assert.equal(characters[0].slug, "test-hero");
  assert.equal(characters[0].displayName, "Test Hero");
  assert.equal(characters[0].savedAt, 1795956253000);
});

test("a character saved before the addon could read its level, a /reload seconds after logging in, isn't listed yet", function skipsHalfSavedCharacters() {
  const { state } = resetPlanner();
  const halfSaved = heroRecord("New", "true").filter(function isNotLevel(line) {
    return !line.startsWith("[\"level\"]");
  });
  rememberAddonCharacters(parseAddonSave(savedFile([halfSaved, heroRecord("Test", "true")])));
  assert.deepEqual(Object.keys(state.snapshots), ["test-hero"]);
  assert.equal(setupStepsView().steps[2].note, "Found 1 character");
  assert.deepEqual(parseAddonSave(savedFile([halfSaved])), []);
  localStorage.clear();
});

test("turns an addon save into a planner snapshot", function turnsAnAddonSaveInto() {
  resetPlanner(CATALOG);
  const character = parseAddonSave(savedFile([heroRecord("Test", "true")]))[0];
  const snapshot = addonSnapshot(character);
  assert.equal(snapshot.level, 44);
  assert.equal(snapshot.className, "Druid");
  assert.equal(snapshot.faction, "Horde");
  assert.equal(snapshot.factionType, "HORDE");
  assert.equal(snapshot.ruleset, "PvP");
  assert.equal(snapshot.lastLogout, 1795956253000);
  assert.equal(snapshot.render, "https://render.worldofwarcraft.com/forever-eu/character/1234/135/1234567-main-raw.png");
  assert.deepEqual(worn(snapshot, "FEET").stats, { INTELLECT: 4, SPIRIT: 4 });
  assert.equal(worn(snapshot, "FEET").name, "Buccaneer's Boots of the Owl");
  assert.equal(worn(snapshot, "FEET").icon, 132539);
  assert.deepEqual(worn(snapshot, "BACK").stats, {});
  assert.equal(worn(snapshot, "BACK").name, "Hawk Cloak");
  assert.equal(worn(snapshot, "SHIRT").id, 300);
  assert.deepEqual(worn(snapshot, "SHIRT").stats, {});
  assert.deepEqual(snapshot.talentSpecs, ["druid-feral-cat", "druid-restoration"]);
  assert.deepEqual(snapshot.offTalentSpecs, ["druid-restoration"]);
  assert.deepEqual(snapshot.talentHit, [{ melee: 3, spell: 1 }, null]);
  assert.deepEqual(snapshot.talentPoints, [{ Balance: 4, "Feral Combat": 31, Restoration: 0 }, { Balance: 0, "Feral Combat": 0, Restoration: 33 }]);
  assert.deepEqual(snapshot.professions, [{ name: "Leatherworking", skillPoints: 165, maxSkillPoints: 225, recipeIds: [2149, 2152] }]);
  assert.deepEqual(snapshot.reputations, { 76: 5 });
  assert.deepEqual(snapshot.completedQuestIds, [2, 25]);
  assert.deepEqual(snapshot.questLog, [{ questId: 624, complete: true }, { questId: 609, complete: false }]);
  assert.equal(CATALOG[0].name, "Buccaneer's Boots");
});

const STAFF_LINK = "|cnIQ2:|Hitem:400::::::::44:1484::11:::::::|h[Old Staff]|h|r";
const CLOAK_LINK = "|cnIQ2:|Hitem:200::::::::44:1484::1::1:28:5245:::::|h[Hawk Cloak]|h|r";

function detailLines(slotKey: string, link: string, fields: Record<string, string | number>, stats: Record<string, number>): string[] {
  const lines = ["[\"" + slotKey + "\"] = {", "[\"link\"] = \"" + link + "\","];
  for (const name of Object.keys(fields)) {
    lines.push("[\"" + name + "\"] = " + JSON.stringify(fields[name]) + ",");
  }
  lines.push("[\"stats\"] = {");
  for (const name of Object.keys(stats)) {
    lines.push("[\"" + name + "\"] = " + stats[name] + ",");
  }
  lines.push("},", "},");
  return lines;
}

function heroWithDetails(): string[] {
  const record = heroRecord("Test", "true").map(function withStaff(line) {
    if (line.startsWith("[\"SHIRT\"]")) {
      return line + "\n[\"MAIN_HAND\"] = \"" + STAFF_LINK + "\",";
    }
    return line;
  });
  const details = ["[\"equipmentDetails\"] = {"].concat(
    detailLines("BACK", CLOAK_LINK, { name: "Hawk Cloak", quality: 2, itemLevel: 35, requiredLevel: 30, itemType: "Armor", itemSubType: "Cloth", equipLocation: "INVTYPE_CLOAK" }, { ITEM_MOD_STRENGTH_SHORT: 3, RESISTANCE0_NAME: 23, ITEM_MOD_AGILITY_SHORT: 7 }),
    detailLines("MAIN_HAND", STAFF_LINK, { name: "Old Staff", quality: 2, itemLevel: 30, requiredLevel: 25, itemType: "Weapon", itemSubType: "Staves", equipLocation: "INVTYPE_2HWEAPON" }, { ITEM_MOD_DAMAGE_PER_SECOND_SHORT: 15.17241382598877, ITEM_MOD_SHADOW_DAMAGE_DONE_SHORT: 6, ITEM_MOD_PHYSICAL_DAMAGE_DONE_SHORT: 2, ITEM_MOD_SPELL_POWER_SHORT: 26, RESISTANCE5_NAME: 5 }),
    detailLines("SHIRT", "|cnIQ1:|Hitem:301::::::::44:1484::75:::::::|h[Other Shirt]|h|r", { name: "Other Shirt", quality: 1, equipLocation: "INVTYPE_BODY" }, { ITEM_MOD_STAMINA_SHORT: 9 }),
    ["},"]
  );
  return record.slice(0, -1).concat(details, record.slice(-1));
}

test("gear the planner's item data lacks gets the stats the addon read in game", function gearThePlannerSItem() {
  resetPlanner(CATALOG);
  const character = parseAddonSave(savedFile([heroWithDetails()]))[0];
  const snapshot = addonSnapshot(character);
  const cloak = worn(snapshot, "BACK");
  assert.deepEqual(cloak.stats, { STRENGTH: 3, AGILITY: 7 });
  assert.equal(cloak.armor, 23);
  assert.equal(cloak.slot, "CLOAK");
  assert.equal(cloak.itemSubclass, "Cloth");
  assert.equal(cloak.quality, "UNCOMMON");
  assert.equal(cloak.requiredLevel, 30);
  const staff = worn(snapshot, "MAIN_HAND");
  assert.equal(staff.slot, "TWOHWEAPON");
  assert.equal(staff.itemSubclass, "Staff", "the game says Staves");
  assert.deepEqual(staff.weapon, { damagePerSecond: 15.17 });
  assert.deepEqual(staff.stats, { BONUS_STAT_SHADOW_DAMAGE_DONE: 6, BONUS_STAT_PHYSICAL_DAMAGE_DONE: 2, SPELL_POWER: 26 });
  assert.deepEqual(worn(snapshot, "SHIRT").stats, {});
  assert.deepEqual(worn(snapshot, "FEET").stats, { INTELLECT: 4, SPIRIT: 4 });
});

function withLines(record: string[], afterPrefix: string, lines: string[]): string[] {
  const index = record.findIndex(function startsWithPrefix(line) {
    return line.startsWith(afterPrefix);
  });
  return record.slice(0, index + 1).concat(lines, record.slice(index + 1));
}

test("worn gear counts its enchant, for items the planner knows and for those with only the stats read in game", function wornGearIsEnchanted() {
  resetPlanner(CATALOG);
  window.FOREVER_ENCHANTS = { effects: { 8204: { text: "Stamina +5", stats: { STAMINA: 5 } }, 15: { text: "Agility +2, Armor +8", stats: { AGILITY: 2 }, armor: 8 } }, recipes: {}, items: {}, fits: [] };
  const enchantedCloak = CLOAK_LINK.replace("Hitem:200:", "Hitem:200:15");
  const record = heroWithDetails().map(function withEnchantedCloak(line) {
    return line.replace(CLOAK_LINK, enchantedCloak);
  });
  const snapshot = addonSnapshot(parseAddonSave(savedFile([record]))[0]);
  const boots = worn(snapshot, "FEET");
  assert.equal(boots.name, "Buccaneer's Boots of the Owl");
  assert.equal(boots.icon, 132539);
  assert.equal(boots.enchantId, 8204);
  assert.deepEqual(boots.stats, { INTELLECT: 4, SPIRIT: 4, STAMINA: 5 });
  const cloak = worn(snapshot, "BACK");
  assert.equal(cloak.enchantId, 15);
  assert.deepEqual(cloak.stats, { STRENGTH: 3, AGILITY: 9 });
  assert.equal(cloak.armor, 31);
  assert.equal(worn(snapshot, "SHIRT").enchantId, undefined);
  assert.deepEqual(CATALOG[0].stats, {});
});

test("the saved race ID reaches the snapshot, and a save without one has none", function readsTheRaceId() {
  resetPlanner(CATALOG);
  const withRace = parseAddonSave(savedFile([withLines(heroRecord("Test", "true"), "[\"raceName\"]", ["[\"raceId\"] = 96,"])]))[0];
  assert.equal(addonSnapshot(withRace).raceId, 96);
  const withoutRace = parseAddonSave(savedFile([heroRecord("Test", "true")]))[0];
  assert.equal(addonSnapshot(withoutRace).raceId, undefined);
});

test("gear links from the bags, bank and mailbox reach the inventory as each copy's bonus IDs and enchant, by place", function readsGearLinks() {
  resetPlanner(CATALOG);
  const links = [
    "[\"bags\"] = {",
    "[7431] = 1,",
    "},",
    "[\"bagLinks\"] = {",
    "[7431] = {",
    "\"|cnIQ2:|Hitem:7431::::::::22:1490::1:1:12757:1:28:5253:::::|h[Twilight Pants of Fiery Wrath]|h|r\",",
    "},",
    "},",
    "[\"mailLinks\"] = {",
    "[7431] = {",
    "\"|cnIQ2:|Hitem:7431:15:::::::22:1490::1:1:12758:1:28:5253:::::|h[Twilight Pants of the Owl]|h|r\",",
    "},",
    "},"
  ];
  const character = parseAddonSave(savedFile([withLines(heroRecord("Test", "true"), "[\"level\"]", links)]))[0];
  const inventory = addonInventory([character]);
  assert.deepEqual(inventory?.characters["Test Hero"].gearCopies, { bags: { 7431: [{ bonusIds: [12757], enchantId: 0 }] }, mail: { 7431: [{ bonusIds: [12758], enchantId: 15 }] } });
});

test("two copies that differ only in their enchant stay two copies, and only the unbound one is listed as unbound", function keepsEnchantedCopyApart() {
  resetPlanner(CATALOG);
  const plain = "\"|cnIQ2:|Hitem:7431::::::::22:1490::1:1:12757:1:28:5253:::::|h[Twilight Pants of Fiery Wrath]|h|r\",";
  const enchanted = plain.replace("Hitem:7431:", "Hitem:7431:15");
  const links = ["[\"bags\"] = {", "[7431] = 2,", "},", "[\"bagLinks\"] = {", "[7431] = {", enchanted, plain, "},", "},", "[\"bagUnboundLinks\"] = {", "[7431] = {", plain, "},", "},"];
  const character = parseAddonSave(savedFile([withLines(heroRecord("Test", "true"), "[\"level\"]", links)]))[0];
  const holder = addonInventory([character])?.characters["Test Hero"];
  assert.deepEqual(holder?.gearCopies, { bags: { 7431: [{ bonusIds: [12757], enchantId: 15 }, { bonusIds: [12757], enchantId: 0 }] } });
  assert.deepEqual(holder?.unboundGear, { bags: { 7431: [{ bonusIds: [12757], enchantId: 0 }] } });
});

test("the bags' and bank's unbound gear links and the trained weapon spells are read from a 0.9.0 save; an older save has neither", function readsUnboundGearAndWeapons() {
  resetPlanner(CATALOG);
  const lines = [
    "[\"bags\"] = {",
    "[7431] = 1,",
    "},",
    "[\"bagUnboundLinks\"] = {",
    "[7431] = {",
    "\"|cnIQ2:|Hitem:7431::::::::22:1490::1:1:12758:1:28:5253:::::|h[Twilight Pants of the Owl]|h|r\",",
    "},",
    "},",
    "[\"weaponSpells\"] = {",
    "198,",
    "227,",
    "},"
  ];
  const character = parseAddonSave(savedFile([withLines(heroRecord("Test", "true"), "[\"level\"]", lines)]))[0];
  assert.deepEqual(addonInventory([character])?.characters["Test Hero"].unboundGear, { bags: { 7431: [{ bonusIds: [12758], enchantId: 0 }] } }, "a bank not opened since then says nothing about what is bound there");
  assert.deepEqual(addonSnapshot(character).weaponSpells, [198, 227]);
  const older = parseAddonSave(savedFile([withLines(heroRecord("Test", "true"), "[\"level\"]", ["[\"bags\"] = {", "[7431] = 1,", "},"])]))[0];
  assert.deepEqual(addonInventory([older])?.characters["Test Hero"].unboundGear, {});
  assert.equal(addonSnapshot(older).weaponSpells, undefined);
});

test("a character without the PvP rule gets the normal ruleset", function aCharacterWithoutThePvp() {
  resetPlanner(CATALOG);
  const character = parseAddonSave(savedFile([heroRecord("Test", "false")]))[0];
  assert.equal(addonSnapshot(character).ruleset, "Normal");
});

function isPvpLine(line: string): boolean {
  return line.startsWith("[\"pvp\"]");
}

function withRule(record: string[], rule: string): string[] {
  const index = record.findIndex(isPvpLine);
  return record.slice(0, index + 1).concat(["[\"" + rule + "\"] = true,"], record.slice(index + 1));
}

function withRoleplay(record: string[]): string[] {
  return withRule(record, "roleplay");
}

test("a roleplay character gets the RP ruleset, and RP-PvP with the PvP rule", function aRoleplayCharacterGets() {
  resetPlanner(CATALOG);
  const roleplay = parseAddonSave(savedFile([withRoleplay(heroRecord("Test", "false"))]))[0];
  assert.equal(addonSnapshot(roleplay).ruleset, "RP");
  const roleplayPvp = parseAddonSave(savedFile([withRoleplay(heroRecord("Test", "true"))]))[0];
  assert.equal(addonSnapshot(roleplayPvp).ruleset, "RP-PvP");
});

test("a hardcore character gets the Hardcore ruleset, Hardcore PvP with the PvP rule, and keeps the PvP Stamina rule", function aHardcoreCharacterGets() {
  resetPlanner(CATALOG);
  const hardcore = addonSnapshot(parseAddonSave(savedFile([withRule(withRoleplay(heroRecord("Test", "false")), "hardcore")]))[0]);
  assert.deepEqual([hardcore.ruleset, isPvpRuleset(hardcore)], ["Hardcore", false]);
  const hardcorePvp = addonSnapshot(parseAddonSave(savedFile([withRule(heroRecord("Test", "true"), "hardcore")]))[0]);
  assert.deepEqual([hardcorePvp.ruleset, isPvpRuleset(hardcorePvp)], ["Hardcore PvP", true]);
});

test("the character's gold comes from the addon, and is unknown when the save has none", function theCharacterSGoldComes() {
  resetPlanner(CATALOG);
  const character = parseAddonSave(savedFile([heroRecord("Test", "false")]))[0];
  assert.equal(addonSnapshot(character).money, null);
  character.record.money = 337012;
  assert.equal(addonSnapshot(character).money, 337012);
});

test("characters come only from the addon saves, are added by themselves, and are remembered for the next visit", function charactersComeOnlyFromThe() {
  const { state } = resetPlanner(CATALOG);
  function namesOf(characters: { displayName: string }[]): string[] {
    return characters.map(function nameOf(character) { return character.displayName; });
  }
  state.settings.characters.push({ slug: "old-hero", displayName: "Old Hero", hiddenItemIds: [] });
  state.settings.selectedCharacterSlug = "old-hero";
  rememberAddonCharacters(parseAddonSave(savedFile([heroRecord("Test", "true"), heroRecord("Other", "false")])));
  assert.equal(state.snapshots["test-hero"].level, 44);
  assert.equal(state.snapshots["other-hero"].ruleset, "Normal");
  assert.equal(state.snapshots["old-hero"], undefined);
  assert.deepEqual(namesOf(state.settings.characters), ["Test Hero", "Old Hero", "Other Hero"]);
  assert.deepEqual(namesOf(listedCharacters()), ["Test Hero", "Other Hero"]);
  assert.equal(state.settings.selectedCharacterSlug, "test-hero");
  state.addonCharacters = null;
  applyAddonCharacters();
  assert.deepEqual(namesOf(listedCharacters()), []);
  restoreAddonCharacters();
  assert.deepEqual(namesOf(listedCharacters()), ["Test Hero", "Other Hero"]);
  rememberAddonCharacters(null);
  state.addonCharacters = null;
  restoreAddonCharacters();
  assert.deepEqual(namesOf(listedCharacters()), []);
  assert.equal(localStorage.getItem(STORAGE_KEYS.addonCharacters), null);
});

test("professions and perks are known by their IDs, so a game in another language still matches", function professionsAndPerksAreKnown() {
  resetPlanner();
  const german = heroRecord("Test", "true").map(function translated(line) {
    return line.replace("[\"name\"] = \"Leatherworking\",", "[\"name\"] = \"Lederverarbeitung\", [\"skillLineId\"] = 165,").replace("[\"className\"] = \"Druid\",", "[\"className\"] = \"Druide\",").replace("[\"factionName\"] = \"Horde\",", "[\"factionName\"] = \"Horda\",");
  });
  const perkStart = german.indexOf("[110450] = {");
  german.splice(perkStart, 3, "[110286] = {", "[\"name\"] = \"Feilschen\",", "[\"rank\"] = 2,", "},", "[110290] = {", "[\"name\"] = \"Überstunden\",", "[\"rank\"] = 3,");
  const characters = parseAddonSave(savedFile([german]));
  assert.deepEqual(characters[0].perks, { Bartering: 2, "Working Overtime": 3 });
  const snapshot = addonSnapshot(characters[0]);
  assert.deepEqual(snapshot.professions.map(function nameOf(profession) { return profession.name; }), ["Leatherworking"]);
  assert.equal(snapshot.className, "Druid");
  assert.equal(snapshot.faction, "Horde");
});

test("what the addon saved in bags, bank and mailbox is the characters' inventory, with the recipes each one knows", function addonInventoryOfCharacters() {
  resetPlanner();
  assert.equal(addonInventory(parseAddonSave(savedFile([heroRecord("Test", "true")]))), null);
  const holding = heroRecord("Test", "true");
  holding.splice(holding.length - 1, 0, "[\"money\"] = 5000,", "[\"bags\"] = {", "[2589] = 25,", "},", "[\"bank\"] = {", "[2592] = 10,", "},", "[\"mail\"] = {", "},");
  const inventory = addonInventory(parseAddonSave(savedFile([holding, heroRecord("Other", "false")])));
  assert.ok(inventory);
  assert.deepEqual(Object.keys(inventory.characters), ["Test Hero"]);
  const hero = inventory.characters["Test Hero"];
  assert.deepEqual([hero.faction, hero.ruleset, hero.classKey, hero.money], ["Horde", "PvP", "DRUID", 5000]);
  assert.deepEqual([hero.bags, hero.bank, hero.mail], [{ 2589: 25 }, { 2592: 10 }, {}]);
  assert.deepEqual(hero.professions, [{ name: "Leatherworking", recipeIds: [2149, 2152] }]);
});

test("mail a character sent counts in the receiver's mailbox until the receiver next opens it", function mailOnItsWay() {
  resetPlanner();
  const sender = heroRecord("Test", "true");
  sender.splice(sender.length - 1, 0, "[\"bags\"] = {", "},", "[\"sentMail\"] = {", "{", "[\"to\"] = \"Other Hero\",", "[\"at\"] = 1795956300,", "[\"items\"] = {", "[2589] = 20,", "},", "},", "{", "[\"to\"] = \"Other\",", "[\"at\"] = 1795956400,", "[\"items\"] = {", "[2592] = 3,", "},", "},", "{", "[\"to\"] = \"Somebody Else\",", "[\"at\"] = 1795956400,", "[\"items\"] = {", "[2592] = 9,", "},", "},", "},");
  const receiver = heroRecord("Other", "true");
  receiver.splice(receiver.length - 1, 0, "[\"mail\"] = {", "[2589] = 1,", "},", "[\"mailReadAt\"] = 1795956200,");
  let inventory = addonInventory(parseAddonSave(savedFile([sender, receiver])));
  assert.ok(inventory);
  assert.deepEqual(inventory.characters["Other Hero"].mail, { 2589: 21, 2592: 3 });
  assert.deepEqual([inventory.characters["Other Hero"].mailReadAt, inventory.characters["Test Hero"].mailReadAt], [1795956200000, 0]);
  assert.deepEqual(inventory.characters["Test Hero"].mail, {});
  const readLater = heroRecord("Other", "true");
  readLater.splice(readLater.length - 1, 0, "[\"mail\"] = {", "[2589] = 21,", "},", "[\"mailReadAt\"] = 1795956350,");
  inventory = addonInventory(parseAddonSave(savedFile([sender, readLater])));
  assert.ok(inventory);
  assert.deepEqual(inventory.characters["Other Hero"].mail, { 2589: 21, 2592: 3 });
});

test("gear on its way by mail keeps its suffix and enchant, next to a copy already in the mailbox", function mailedGearKeepsItsLinks() {
  resetPlanner();
  const plain = "\"|cnIQ2:|Hitem:7431::::::::24:1484::1:1:12757:::::|h[Pants]|h|r\",";
  const enchanted = "\"|cnIQ2:|Hitem:7431:15:::::::24:1484::1:1:12757:::::|h[Pants]|h|r\",";
  const sender = heroRecord("Test", "true");
  sender.splice(sender.length - 1, 0, "[\"bags\"] = {", "},", "[\"sentMail\"] = {", "{", "[\"to\"] = \"Other\",", "[\"at\"] = 1795956300,", "[\"items\"] = {", "[7431] = 1,", "},", "[\"links\"] = {", "[7431] = {", enchanted, "},", "},", "},", "},");
  const receiver = heroRecord("Other", "true");
  receiver.splice(receiver.length - 1, 0, "[\"mail\"] = {", "[7431] = 1,", "},", "[\"mailLinks\"] = {", "[7431] = {", plain, "},", "},", "[\"mailReadAt\"] = 1795956200,");
  const holder = addonInventory(parseAddonSave(savedFile([sender, receiver])))?.characters["Other Hero"];
  assert.deepEqual(holder?.mail, { 7431: 2 });
  assert.deepEqual(holder?.gearCopies?.mail, { 7431: [{ bonusIds: [12757], enchantId: 0 }, { bonusIds: [12757], enchantId: 15 }] });
});

test("mail on its way counts for its receiver whatever capitals the name was typed with", function mailToLowerCaseName() {
  resetPlanner();
  const sender = heroRecord("Test", "true");
  sender.splice(sender.length - 1, 0, "[\"bags\"] = {", "},", "[\"sentMail\"] = {", "{", "[\"to\"] = \"other hero\",", "[\"at\"] = 1795956300,", "[\"items\"] = {", "[2589] = 20,", "},", "},", "{", "[\"to\"] = \"OTHER\",", "[\"at\"] = 1795956400,", "[\"items\"] = {", "[2592] = 3,", "},", "},", "},");
  const receiver = heroRecord("Other", "true");
  receiver.splice(receiver.length - 1, 0, "[\"mail\"] = {", "},", "[\"mailReadAt\"] = 1795956200,");
  const inventory = addonInventory(parseAddonSave(savedFile([sender, receiver])));
  assert.ok(inventory);
  assert.deepEqual(inventory.characters["Other Hero"].mail, { 2589: 20, 2592: 3 });
});

test("a hidden character is left out, its inventory too, however often the addon saves it", function aHiddenCharacterStaysOut() {
  const { state } = resetPlanner(CATALOG);
  function namesOf(characters: { displayName?: string; name?: string }[]): (string | undefined)[] {
    return characters.map(function nameOf(character) { return character.displayName || character.name; });
  }
  const savedSeconds = 1795956253;
  function withBags(record: string[]): string[] {
    const holding = record.slice();
    holding.splice(holding.length - 1, 0, "[\"bags\"] = {", "[2589] = 5,", "},");
    return holding;
  }
  rememberAddonCharacters(parseAddonSave(savedFile([withBags(heroRecord("Test", "true")), withBags(heroRecord("Other", "true"))])));
  state.settings.selectedCharacterSlug = "other-hero";
  (findCharacter("other-hero") as Character).isHidden = true;
  applyAddonCharacters();
  state.inventory = addonInventory(state.addonCharacters);
  assert.deepEqual(namesOf(listedCharacters()), ["Test Hero"]);
  assert.equal(state.snapshots["other-hero"], undefined);
  assert.equal(state.settings.selectedCharacterSlug, "test-hero");
  assert.deepEqual(Object.keys(state.inventory?.characters || {}), ["Test Hero"]);
  assert.deepEqual(namesOf(includedInventoryCharacters()), ["Test Hero"]);
  const newer = withBags(heroRecord("Other", "true")).map(function savedLater(line) { return line.replace(String(savedSeconds), String(savedSeconds + 60)); });
  rememberAddonCharacters(parseAddonSave(savedFile([withBags(heroRecord("Test", "true")), newer])));
  state.inventory = addonInventory(state.addonCharacters);
  assert.deepEqual(namesOf(listedCharacters()), ["Test Hero"]);
  assert.deepEqual(namesOf(includedInventoryCharacters()), ["Test Hero"]);
});

test("hiding a character in the settings leaves its bags out at once, and Show brings them back", function hidingLeavesBagsOut() {
  const { state } = resetPlanner(CATALOG);
  function holding(name: string): string[] {
    const record = heroRecord(name, "true");
    record.splice(record.length - 1, 0, "[\"bags\"] = {", "[2589] = 5,", "},");
    return record;
  }
  rememberAddonCharacters(parseAddonSave(savedFile([holding("Test"), holding("Other")])));
  state.inventory = addonInventory(state.addonCharacters);
  state.wowFolderConnected = true;
  state.folderErrors = {};
  let redraws = 0;
  usePageRedraw(function countedRedraw() {
    redraws += 1;
  });
  hideCharacter("other-hero");
  assert.equal(redraws, 1);
  assert.deepEqual(Object.keys(state.inventory?.characters || {}), ["Test Hero"]);
  showCharacter("other-hero");
  assert.deepEqual(Object.keys(state.inventory?.characters || {}), ["Test Hero", "Other Hero"]);
  state.folderErrors = { addon: "could not read" };
  state.inventory = null;
  hideCharacter("other-hero");
  assert.equal(state.inventory, null);
});

test("the settings list hidden characters apart, and the last one shown can't be hidden", function listsHiddenApart() {
  const { state } = resetPlanner(CATALOG);
  usePageRedraw(function noRedraw() {
    return;
  });
  function namesOf(rows: { name: string }[]): string[] {
    return rows.map(function nameOf(row) { return row.name; });
  }
  rememberAddonCharacters(parseAddonSave(savedFile([heroRecord("Test", "true"), heroRecord("Other", "true")])));
  assert.deepEqual(namesOf(characterListView().shown), ["Test Hero", "Other Hero"]);
  assert.equal(characterListView().canHide, true);
  const shownSummary = characterListView().shown[1].summary;
  hideCharacter("other-hero");
  const view = characterListView();
  assert.deepEqual(namesOf(view.shown), ["Test Hero"]);
  assert.deepEqual(namesOf(view.hidden), ["Other Hero"]);
  assert.equal(view.hidden[0].summary, shownSummary);
  assert.equal(view.canHide, false);
  rememberAddonCharacters(parseAddonSave(savedFile([heroRecord("Test", "true")])));
  assert.deepEqual(namesOf(characterListView().hidden), [], "a hidden character without a save has nothing to show");
  assert.equal(state.settings.characters.length, 2);
});

test("a hidden character still leaves the bags out after the folder permission lapses, and a backup without it brings them back", async function hiddenAfterPermissionLapse() {
  const { state } = resetPlanner(CATALOG);
  function holding(name: string): string[] {
    const record = heroRecord(name, "true");
    record.splice(record.length - 1, 0, "[\"bags\"] = {", "[2589] = 5,", "},");
    return record;
  }
  rememberAddonCharacters(parseAddonSave(savedFile([holding("Test"), holding("Other")])));
  state.inventory = addonInventory(state.addonCharacters);
  state.wowFolderConnected = false;
  state.folderErrors = {};
  const backup = JSON.stringify(state.settings);
  hideCharacter("other-hero");
  assert.deepEqual(Object.keys(state.inventory?.characters || {}), ["Test Hero"]);
  const statusLine = { textContent: "", dataset: {} };
  globalThis.document = { getElementById: function statusElement() { return statusLine; } } as unknown as Document;
  await importSettings(new File([backup], "upgradinator-settings.json", { type: "application/json" }));
  Reflect.deleteProperty(globalThis, "document");
  assert.equal(statusLine.textContent, "Settings loaded.");
  assert.deepEqual(Object.keys(state.inventory?.characters || {}), ["Test Hero", "Other Hero"]);
});

test("the site's newest addon version is the version in the addon's own files", function theSiteSNewestAddon() {
  assert.match(readFileSync("addons/Upgradinator/Upgradinator.toc", "utf8"), new RegExp("## Version: " + NEWEST_ADDON_VERSION.replace(/\./g, "\\.") + "\\r?\\n"));
  assert.match(readFileSync("addons/Upgradinator/Upgradinator.lua", "utf8"), new RegExp("local ADDON_VERSION = \"" + NEWEST_ADDON_VERSION.replace(/\./g, "\\.") + "\""));
});

test("each character comes from its newest save, and the addon that wrote the newest save decides the notice", function eachCharacterComesFromIts() {
  const oldSave = savedFile([heroRecord("Test", "true"), heroRecord("Other", "true")]).replace("[\"addonVersion\"] = \"0.1.2\"", "[\"addonVersion\"] = \"0.3.1\"");
  const newSave = savedFile([heroRecord("Test", "true")]).replace("[\"savedAt\"] = 1795956253", "[\"savedAt\"] = 1795959999").replace("[\"addonVersion\"] = \"0.1.2\"", "[\"addonVersion\"] = \"0.4.0\"");
  const characters = charactersFromSaves([newSave, oldSave]);
  assert.deepEqual(characters.map(function versionOf(character) { return character.displayName + " " + character.addonVersion; }).sort(), ["Other Hero 0.3.1", "Test Hero 0.4.0"]);
  assert.equal(installedAddonVersion(characters), "0.4.0", "an account not played since the update doesn't keep the notice up");
  assert.equal(installedAddonVersion(charactersFromSaves([oldSave.replace("[\"savedAt\"] = 1795956253", "[\"savedAt\"] = 1"), newSave]).filter(function isTest(character) { return character.displayName === "Test Hero"; })), "0.4.0");
  assert.equal(installedAddonVersion(charactersFromSaves([savedFile([])])), null);
});

test("the addon of the newest save with characters decides whether the addon is out of date", function theNewestSaveSAddon() {
  assert.equal(isOlderVersion("0.2.0", "0.3.1"), true);
  assert.equal(isOlderVersion("0.10.0", "0.3.1"), false);
  assert.equal(isOlderVersion("0.3.1", "0.3.1"), false);
  assert.equal(isOlderVersion("", "0.3.1"), true);
  const oldSave = savedFile([heroRecord("Test", "true")]);
  const newSave = savedFile([heroRecord("Other", "true")]).replace("[\"addonVersion\"] = \"0.1.2\"", "[\"addonVersion\"] = \"0.3.1\"").replace("[\"savedAt\"] = 1795956253", "[\"savedAt\"] = 1795959999");
  const emptySave = savedFile([]).replace("[\"addonVersion\"] = \"0.1.2\"", "[\"addonVersion\"] = \"0.0.1\"");
  assert.equal(installedAddonVersion(charactersFromSaves([newSave, oldSave, emptySave])), "0.3.1");
  assert.equal(installedAddonVersion(charactersFromSaves([oldSave, emptySave])), "0.1.2");
  assert.equal(installedAddonVersion(charactersFromSaves([emptySave])), null);
});

test("the gear page says when QuestieDB or auction house prices are missing, but only once a folder is connected", function theGearPageSaysWhen() {
  const { state } = resetPlanner();
  function keys(): string[] {
    return missingDataNotices().map(function keyOf(notice) { return notice.key; });
  }
  state.wowFolderConnected = false;
  state.questie = null;
  state.tsm = null;
  assert.deepEqual(keys(), []);
  state.wowFolderConnected = true;
  assert.deepEqual(keys(), []);
  state.folderRead = true;
  assert.deepEqual(keys(), ["questie", "prices"]);
  assert.equal(missingDataNotices()[0].linkUrl, "https://www.curseforge.com/wow/addons/questiedb");
  assert.equal(missingDataNotices()[0].title, "QuestieDB isn't installed");
  assert.equal(missingDataNotices()[0].text, ", so drops, vendors and some quest rewards are missing. ");
  state.folderErrors = { questie: "bad record" };
  assert.equal(missingDataNotices()[0].title, "QuestieDB couldn't be read");
  assert.equal(missingDataNotices()[0].linkLabel, "Update QuestieDB");
  state.folderErrors = {};
  state.tsm = tsmPrices({ scope: null });
  assert.deepEqual(keys(), ["questie"]);
  useFolderScope({
    currentPriceScope: function pvpHorde() {
      return { ruleset: "PvP", faction: "Horde" };
    },
    questieItemIds: function noItems() {
      return [];
    },
    questieQuestIds: function noQuests() {
      return [];
    }
  });
  assert.deepEqual(keys(), ["questie", "price-scope"]);
  state.questie = questieDetails({ items: {} });
  state.tsm = tsmPrices({ scope: "PvP-Horde" });
  assert.deepEqual(keys(), []);
  state.wowFolderConnected = false;
});

test("an out of date addon gets a notice with both versions, an up to date one or no folder none", function anOutOfDateAddon() {
  const { state } = resetPlanner();
  state.addonVersion = "0.2.0";
  assert.equal(addonNoticeView().update?.versions, "(0.2.0; the newest is " + NEWEST_ADDON_VERSION + ")");
  state.addonVersion = "";
  assert.equal(addonNoticeView().update?.versions, "(the newest is " + NEWEST_ADDON_VERSION + ")");
  state.addonVersion = NEWEST_ADDON_VERSION;
  assert.equal(addonNoticeView().update, null);
  state.addonVersion = null;
  assert.equal(addonNoticeView().update, null);
});

test("the Bartering and Working Overtime ranks are the ones the addon read", function readsTheLegacyPerksThe() {
  const { character, state } = resetPlanner();
  const characters = parseAddonSave(savedFile([heroRecord("Test", "true")]));
  assert.deepEqual(characters[0].perks, { Bartering: 2 });
  assert.equal(barteringRankOf(character), 0);
  state.snapshots[character.slug] = addonSnapshot(characters[0]);
  assert.deepEqual(state.snapshots[character.slug].perks, { Bartering: 2 });
  assert.equal(barteringRankOf(character), 2);
  assert.equal(workingOvertimeRankOf(character), 0);
  state.snapshots[character.slug] = Object.assign({}, state.snapshots[character.slug], { perks: {} });
  assert.equal(barteringRankOf(character), 0);
});

test("a save that can't be read is skipped, and the characters it held stay as they were last read", function skipsUnreadableSave() {
  resetPlanner();
  const good = savedFile([heroRecord("Test", "true")]);
  const cutOff = savedFile([heroRecord("Other", "true")]).slice(0, 120);
  const reading = readAddonSaves([{ text: good, modifiedAt: 0 }, { text: cutOff, modifiedAt: 0 }]);
  assert.equal(reading.unreadable, 1);
  assert.deepEqual(reading.characters.map(function nameOf(character) { return character.displayName; }), ["Test Hero"]);
  const earlier = charactersFromSaves([savedFile([heroRecord("Test", "true"), heroRecord("Other", "true")])]);
  assert.deepEqual(withEarlierCharacters(reading.characters, earlier).map(function nameOf(character) { return character.displayName; }), ["Test Hero", "Other Hero"]);
});

test("an empty save, as WoW leaves it while writing, counts as unreadable, so it never empties the character list", function emptySaveIsUnreadable() {
  resetPlanner();
  const reading = readAddonSaves([{ text: savedFile([heroRecord("Test", "true")]), modifiedAt: 5000 }, { text: "", modifiedAt: 6000 }]);
  assert.equal(reading.unreadable, 1);
  assert.deepEqual(reading.characters.map(function nameOf(character) { return character.displayName; }), ["Test Hero"]);
  assert.equal(readAddonSaves([{ text: "  \r\n", modifiedAt: 6000 }]).unreadable, 1);
  assert.equal(readAddonSaves([{ text: savedFile([]), modifiedAt: 6000 }]).unreadable, 0);
});

test("each character's inventory says when its own save file was written", function inventoryKeepsWriteTime() {
  resetPlanner();
  const record = heroRecord("Test", "true");
  record.splice(2, 0, "[\"bags\"] = { [2589] = 3 },");
  const reading = readAddonSaves([{ text: savedFile([record]), modifiedAt: 5000 }]);
  const inventory = addonInventory(reading.characters);
  assert.equal(inventory?.characters["Test Hero"].writtenAt, 5000);
});

test("a Spanish client's save reads the same: names with accents, and professions, perks, class and side by ID or token", function spanishClientSave() {
  resetPlanner(CATALOG);
  const spanishCloak = "|cnIQ2:|Hitem:999::::::::44:1484::1:::::::|h[Capa de halcón]|h|r";
  const record = heroRecord("Iñaki", "true").map(function inSpanish(line) {
    return line
      .replace("[\"surname\"] = \"Hero\"", "[\"surname\"] = \"Peñalver\"")
      .replace("[\"className\"] = \"Druid\"", "[\"className\"] = \"Druida\"")
      .replace("[\"factionName\"] = \"Horde\"", "[\"factionName\"] = \"Horda\"")
      .replace("[\"name\"] = \"Leatherworking\",", "[\"name\"] = \"Peletería\", [\"skillLineId\"] = 165,")
      .replace("[110450] = {", "[110286] = {")
      .replace("[\"name\"] = \"Bartering\"", "[\"name\"] = \"Trueque\"")
      .replace(/^\["BACK"\] = .*$/, "[\"BACK\"] = \"" + spanishCloak + "\",");
  });
  const details = ["[\"equipmentDetails\"] = {"].concat(
    detailLines("BACK", spanishCloak, { name: "Capa de halcón", quality: 2, itemType: "Armadura", itemSubType: "Tela", equipLocation: "INVTYPE_CLOAK" }, { ITEM_MOD_STAMINA_SHORT: 5 }),
    ["},"]
  );
  const character = parseAddonSave(savedFile([record.slice(0, -1).concat(details, record.slice(-1))]))[0];
  assert.equal(character.displayName, "Iñaki Peñalver");
  assert.equal(character.slug, "iñaki-peñalver");
  const snapshot = addonSnapshot(character);
  assert.equal(snapshot.className, "Druid");
  assert.equal(snapshot.faction, "Horde");
  assert.equal(snapshot.factionType, "HORDE");
  assert.equal(snapshot.professions[0].name, "Leatherworking");
  assert.deepEqual(snapshot.perks, { Bartering: 2 });
  const cloak = worn(snapshot, "BACK");
  assert.equal(cloak.name, "Capa de halcón");
  assert.equal(cloak.slot, "CLOAK");
  assert.deepEqual(cloak.stats, { STAMINA: 5 });
});

test("a tool page without a saved character says so and points to the Gear page, once the folder was read", function toolPageWithoutCharacter() {
  const { state } = resetPlanner(CATALOG);
  function keys(): string[] {
    return toolPageNotices().map(function keyOf(notice) { return notice.key; });
  }
  assert.deepEqual(keys(), []);
  state.snapshots = {};
  assert.deepEqual(toolPageNotices().map(function lineOf(notice) { return notice.title + notice.text + notice.linkLabel + notice.after; }), ["No character yet. Set up on the Gear page first."]);
  assert.equal(toolPageNotices()[0].linkUrl, "index.html");
  state.wowFolderConnected = true;
  state.folderRead = false;
  assert.deepEqual(keys(), []);
  state.folderRead = true;
  assert.deepEqual(keys(), ["no-character"]);
  state.wowFolderConnected = false;
});
