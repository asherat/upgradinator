import test from "node:test";
import assert from "node:assert/strict";
import { wowClient } from "./helpers/wow.ts";
import type { WowClient } from "./helpers/wow.ts";
import { parseAddonSave } from "../web/src/addon-save.ts";
import { isLuaTable } from "../web/src/lua.ts";

const COMPANION = "addons/Upgradinator/Upgradinator.lua";
interface SavedCharacter {
  character: { name: string; guid: string };
  completedQuestIds: number[];
  level?: number;
  money: number;
  gameRules: { pvp: boolean; hardcore: boolean };
  equipment: Record<string, string>;
  equipmentIcons: Record<string, number>;
  reputations: Record<number, { reaction: number; standing: number } | undefined>;
  questLog: { questId: number; complete: boolean }[];
  talents?: { activeGroup: number; groups?: { points: number[]; hit?: { melee: number; spell: number } }[] };
}

interface SavedVariables {
  characters: Record<string, SavedCharacter>;
}

const HELM_LINK = "|cnIQ2:|Hitem:100::::::::44:1484::1::1:28:5245:::::|h[Hawk Helm]|h|r";
const ENCHANTED_HELM_LINK = HELM_LINK.replace("item:100::", "item:100:15:");

async function playedCharacter(savedLua?: string): Promise<WowClient> {
  const wow = await wowClient();
  await wow.run([
    "player.links[1] = \"" + HELM_LINK.replace(/"/g, "\\\"") + "\"",
    "player.icons[1] = 133071",
    "player.completedQuests = { 2, 25 }",
    "player.factions = { { factionID = 76, reaction = 6, currentStanding = 11645 }, { factionID = 469, isHeader = true } }",
    "player.questLog = { { questID = 624 }, { questID = 0, isHeader = true } }",
    "player.completeQuests[624] = true"
  ].join("; "));
  if (savedLua) {
    await wow.run(savedLua);
  }
  await wow.load(COMPANION);
  return wow;
}

async function savedCharacter(wow: WowClient): Promise<SavedCharacter> {
  return wow.get<SavedVariables>("UpgradinatorDB").characters["Testa-Hero"];
}

test("the companion addon listens for every event it saves on", async function theCompanionAddonListensFor() {
  const wow = await playedCharacter();
  for (const event of ["PLAYER_LOGIN", "PLAYER_ENTERING_WORLD", "PLAYER_EQUIPMENT_CHANGED", "UNIT_INVENTORY_CHANGED", "PLAYER_MONEY", "PLAYER_LEVEL_UP", "TRAIT_CONFIG_UPDATED", "ACTIVE_TALENT_GROUP_CHANGED", "ACTIVE_COMBAT_CONFIG_CHANGED", "SKILL_LINES_CHANGED", "SPELLS_CHANGED", "TRADE_SKILL_LIST_UPDATE", "QUEST_LOG_UPDATE", "UPDATE_FACTION", "QUEST_TURNED_IN", "BAG_UPDATE_DELAYED", "BANKFRAME_OPENED", "BANKFRAME_CLOSED", "PLAYERBANKSLOTS_CHANGED", "MAIL_SHOW", "MAIL_INBOX_UPDATE", "MAIL_CLOSED", "MAIL_SEND_SUCCESS", "MAIL_FAILED"]) {
    assert.equal(await wow.run("return isListening(\"" + event + "\")"), true, event);
  }
  wow.close();
});

test("a login saves the character, and five seconds after the loading screen everything else", async function aLoginSavesTheCharacter() {
  const wow = await playedCharacter();
  await wow.run("fireEvent(\"PLAYER_LOGIN\")");
  let saved = await savedCharacter(wow);
  assert.equal(saved.character.name, "Testa");
  assert.equal(saved.character.guid, "Player-1234-0012D687");
  assert.deepEqual(saved.completedQuestIds, [2, 25]);
  assert.equal(saved.level, undefined);
  await wow.run("fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  saved = await savedCharacter(wow);
  assert.equal(saved.level, 44);
  assert.equal(saved.money, 123456);
  assert.equal(saved.gameRules.pvp, true);
  assert.equal(saved.gameRules.hardcore, false);
  assert.equal(saved.equipment.HEAD, HELM_LINK);
  assert.equal(saved.equipmentIcons.HEAD, 133071);
  assert.deepEqual(saved.reputations[76], { reaction: 6, standing: 11645 });
  assert.equal(saved.reputations[469], undefined);
  assert.deepEqual(saved.questLog, [{ questId: 624, complete: true }]);
  assert.equal(saved.talents, undefined);
  wow.close();
});

test("a read that fails or comes back empty keeps what was saved before", async function aReadThatFailsOr() {
  const wow = await playedCharacter("UpgradinatorDB = { dataVersion = 1, characters = { [\"Testa-Hero\"] = { completedQuestIds = { 2, 25 }, talents = { activeGroup = 1 } } } }");
  await wow.run("player.completedQuests = {}; fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  const saved = await savedCharacter(wow);
  assert.deepEqual(saved.completedQuestIds, [2, 25]);
  assert.deepEqual(saved.talents, { activeGroup: 1 });
  wow.close();
});

test("a read that fails is named in the save with its error, and leaves it once it works again", async function namesFailedReads() {
  const wow = await playedCharacter("UpgradinatorDB = { dataVersion = 1, failedReads = { bags = \"an old error\" }, characters = {} }");
  await wow.run("workingGetMoney = GetMoney; GetMoney = nil; fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  assert.match(String(await wow.run("return UpgradinatorDB.failedReads.money")), /attempt to call a nil value/);
  assert.equal(await wow.run("return UpgradinatorDB.failedReads.bags == nil and UpgradinatorDB.failedReads.level == nil"), true);
  await wow.run("GetMoney = workingGetMoney; fireEvent(\"PLAYER_MONEY\")");
  assert.equal(await wow.run("return UpgradinatorDB.failedReads.money == nil"), true);
  await wow.run(LEATHERWORKING_WINDOW + "; workingRecipeList = C_TradeSkillUI.GetAllRecipeIDs; C_TradeSkillUI.GetAllRecipeIDs = nil; fireEvent(\"TRADE_SKILL_LIST_UPDATE\")");
  assert.match(String(await wow.run("return UpgradinatorDB.failedReads.recipes")), /attempt to call a nil value/);
  await wow.run("C_TradeSkillUI.GetAllRecipeIDs = workingRecipeList; fireEvent(\"TRADE_SKILL_LIST_UPDATE\")");
  assert.equal(await wow.run("return UpgradinatorDB.failedReads.recipes == nil"), true);
  wow.close();
});

const TWO_TALENT_GROUPS = [
  "GetNumSpecGroups = function() return 2 end",
  "talentState = { activeGroup = 1, meleeHit = 5, spellHit = 0 }",
  "C_SpecializationInfo = { GetActiveSpecGroup = function() return talentState.activeGroup end, GetCombatConfigIDForSpecGroup = function(group) return 10 + group end }",
  "C_Traits = { GetConfigInfo = function() return { treeIDs = { 7 } } end, GetTreeNodes = function() return { 1 } end, GetNodeInfo = function(configId) return { posX = 1500, ranksPurchased = configId } end }",
  "GetHitModifier = function() return talentState.meleeHit end",
  "GetSpellHitModifier = function() return talentState.spellHit end"
].join("; ");

test("talents save the hit they give for the active group, and the other group keeps its last reading", async function talentsSaveTheHit() {
  const wow = await playedCharacter("UpgradinatorDB = { dataVersion = 1, characters = { [\"Testa-Hero\"] = { talents = { activeGroup = 1, groups = { [2] = { points = { 0, 0, 0 }, hit = { melee = 3, spell = 3 } } } } } } }");
  await wow.run(TWO_TALENT_GROUPS);
  await wow.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  let saved = await savedCharacter(wow);
  assert.deepEqual(saved.talents?.groups?.[0], { points: [11, 0, 0], hit: { melee: 5, spell: 0 } });
  assert.deepEqual(saved.talents?.groups?.[1], { points: [12, 0, 0], hit: { melee: 3, spell: 3 } });
  await wow.run("talentState = { activeGroup = 2, meleeHit = 1, spellHit = 1 }; fireEvent(\"TRAIT_CONFIG_UPDATED\")");
  saved = await savedCharacter(wow);
  assert.equal(saved.talents?.activeGroup, 2);
  assert.deepEqual(saved.talents?.groups?.[0].hit, { melee: 5, spell: 0 });
  assert.deepEqual(saved.talents?.groups?.[1].hit, { melee: 1, spell: 1 });
  wow.close();
});

test("legacy perks are saved by node with their name and rank, without the perk points", async function savesLegacyPerks() {
  const wow = await playedCharacter();
  await wow.run([
    TWO_TALENT_GROUPS,
    "C_Traits.GetConfigIDByTreeID = function(treeId) if treeId == 1188 then return 90 end return nil end",
    "C_Traits.GetConfigInfo = function(configId) if configId == 90 then return { treeIDs = { 1187, 1188 } } end return { treeIDs = { 7 } } end",
    "C_Traits.GetTreeNodes = function(treeId) if treeId == 1187 then return { 110286, 110290 } end return { 1 } end",
    "C_Traits.GetNodeInfo = function(configId, nodeId) if nodeId == 110286 then return { ranksPurchased = 2, maxRanks = 3, activeEntry = { entryID = 5 } } end return { ranksPurchased = 0 } end",
    "C_Traits.GetEntryInfo = function() return { definitionID = 6 } end",
    "C_Traits.GetDefinitionInfo = function() return { spellID = 7 } end",
    "C_Spell = { GetSpellName = function() return \"Bartering\" end }",
    "fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)"
  ].join("; "));
  const [character] = parseAddonSave(String(await wow.run("return savedVariablesText(\"UpgradinatorDB\")")));
  assert.deepEqual(character.record.legacy, { perks: { 110286: { name: "Bartering", rank: 2 } } });
  assert.deepEqual(character.perks, { Bartering: 2 });
  wow.close();
});

test("a talent group switch is read five seconds later, once the game gives the new group's hit", async function aTalentGroupSwitchIsRead() {
  const wow = await playedCharacter();
  await wow.run(TWO_TALENT_GROUPS);
  await wow.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  await wow.run("fireEvent(\"ACTIVE_TALENT_GROUP_CHANGED\"); fireEvent(\"ACTIVE_COMBAT_CONFIG_CHANGED\"); advanceTime(2)");
  let saved = await savedCharacter(wow);
  assert.equal(saved.talents?.activeGroup, 1);
  await wow.run("talentState = { activeGroup = 2, meleeHit = 0, spellHit = 0 }; advanceTime(3)");
  saved = await savedCharacter(wow);
  assert.equal(saved.talents?.activeGroup, 2);
  assert.deepEqual(saved.talents?.groups?.[0].hit, { melee: 5, spell: 0 });
  assert.deepEqual(saved.talents?.groups?.[1].hit, { melee: 0, spell: 0 });
  wow.close();
});

test("an enchant put on worn gear is saved at once, and another player's gear change reads nothing", async function savesWornEnchant() {
  const wow = await playedCharacter();
  await wow.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  await wow.run("player.links[1] = \"" + ENCHANTED_HELM_LINK + "\"; fireEvent(\"UNIT_INVENTORY_CHANGED\", \"target\")");
  assert.equal((await savedCharacter(wow)).equipment.HEAD, HELM_LINK);
  await wow.run("fireEvent(\"UNIT_INVENTORY_CHANGED\", \"player\")");
  assert.equal((await savedCharacter(wow)).equipment.HEAD, ENCHANTED_HELM_LINK);
  await wow.run("advanceTime(60); fireEvent(\"UNIT_INVENTORY_CHANGED\", \"player\")");
  assert.equal(await savedField(wow, "time() - saved.savedAt >= 58"), true, "the game repeats the event dozens of times, and unchanged gear isn't read again");
  wow.close();
});

test("turned-in quests, money and level ups are saved as they happen", async function turnedInQuestsMoneyAnd() {
  const wow = await playedCharacter();
  await wow.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"QUEST_TURNED_IN\", 77); fireEvent(\"QUEST_TURNED_IN\", 77)");
  await wow.run("player.money = 99; fireEvent(\"PLAYER_MONEY\"); fireEvent(\"PLAYER_LEVEL_UP\", 45)");
  const saved = await savedCharacter(wow);
  assert.deepEqual(saved.completedQuestIds, [2, 25, 77]);
  assert.equal(saved.money, 99);
  assert.equal(saved.level, 45);
  wow.close();
});

test("a faction under a folded header in the reputation window keeps its standing up to date, and one the game no longer knows keeps its last", async function readsFoldedFactions() {
  const wow = await playedCharacter("UpgradinatorDB = { dataVersion = 1, characters = { [\"Testa-Hero\"] = { reputations = { [21] = { reaction = 5, standing = 3100 } } } } }");
  await wow.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  await wow.run("for _, faction in ipairs(player.factions) do faction.underFoldedHeader = true end; player.factions[1].reaction = 7; player.factions[1].currentStanding = 21500; fireEvent(\"UPDATE_FACTION\"); advanceTime(2)");
  assert.equal(await wow.run("return C_Reputation.GetNumFactions()"), 0);
  const saved = await savedCharacter(wow);
  assert.deepEqual(saved.reputations[76], { reaction: 7, standing: 21500 });
  assert.deepEqual(saved.reputations[21], { reaction: 5, standing: 3100 });
  assert.equal(saved.reputations[469], undefined);
  wow.close();
});

function savedField(wow: WowClient, path: string): Promise<unknown> {
  return wow.run("local saved = UpgradinatorDB.characters[\"Testa-Hero\"]; return " + path);
}

test("a character's first save says so once in chat, and a character saved before says nothing", async function aCharacterSFirstSave() {
  const wow = await playedCharacter();
  await wow.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  assert.deepEqual(wow.printed(), ["|cff33ff99Upgradinator|r saved Testa Hero. /reload or log out, then press Refresh on asherat.github.io/upgradinator"]);
  await wow.run("fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  assert.equal(wow.printed().length, 1);
  wow.close();
  const known = await playedCharacter("UpgradinatorDB = { dataVersion = 1, characters = { [\"Testa-Hero\"] = { level = 43 } } }");
  await known.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  assert.deepEqual(known.printed(), []);
  known.close();
});

test("a character that logged out before its first full read isn't listed yet, and gets the chat line with the first full save", async function saysSavedAfterFullRead() {
  const wow = await playedCharacter();
  await wow.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(4)");
  const early = String(await wow.run("return savedVariablesText(\"UpgradinatorDB\")"));
  assert.deepEqual(wow.printed(), []);
  assert.deepEqual(parseAddonSave(early), []);
  wow.close();
  const next = await playedCharacter(early);
  await next.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  assert.equal(next.printed().length, 1);
  assert.equal(parseAddonSave(String(await next.run("return savedVariablesText(\"UpgradinatorDB\")"))).length, 1);
  next.close();
});

test("a new character under a saved name starts a fresh record, and the same character keeps its own", async function aNewCharacterUnderSavedName() {
  const earlier = "UpgradinatorDB = { dataVersion = 1, characters = { [\"Testa-Hero\"] = { character = { guid = \"Player-1234-00AAAAAA\" }, level = 43, bank = { [2589] = 5 }, money = 77 } } }";
  const recreated = await playedCharacter(earlier);
  await recreated.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  const fresh = await savedCharacter(recreated) as SavedCharacter & { bank?: unknown };
  assert.equal(fresh.character.guid, "Player-1234-0012D687");
  assert.equal(fresh.bank, undefined);
  assert.equal(recreated.printed().length, 1);
  recreated.close();
  const same = await playedCharacter(earlier.replace("00AAAAAA", "0012D687"));
  await same.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  const kept = await savedCharacter(same) as SavedCharacter & { bank?: unknown };
  assert.notEqual(kept.bank, undefined);
  assert.deepEqual(same.printed(), []);
  same.close();
});

test("bags are saved after the loading screen and when they change; the bank and the mailbox only while they're open", async function bagsAreSavedAfterThe() {
  const wow = await playedCharacter();
  await wow.run([
    "player.containerSlots[0] = 16",
    "player.containers[0] = { [1] = { itemID = 2589, stackCount = 20 }, [3] = { itemID = 2589, stackCount = 5 } }",
    "player.containerSlots[-1] = 28",
    "player.containers[-1] = { [1] = { itemID = 2592, stackCount = 7 } }",
    "player.containerSlots[5] = 10",
    "player.containers[5] = { [2] = { itemID = 2592, stackCount = 3 } }",
    "player.inbox = { { { itemID = 4306, count = 12 } } }",
    "fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)"
  ].join("; "));
  assert.equal(await savedField(wow, "saved.bags[2589]"), 25);
  assert.equal(await savedField(wow, "saved.bank == nil"), true);
  await wow.run("player.containers[0][3] = nil; fireEvent(\"BAG_UPDATE_DELAYED\")");
  assert.equal(await savedField(wow, "saved.bags[2589]"), 20);
  await wow.run("fireEvent(\"BANKFRAME_OPENED\")");
  assert.equal(await savedField(wow, "saved.bank[2592]"), 10);
  await wow.run("fireEvent(\"BANKFRAME_CLOSED\"); player.containers[-1] = {}; fireEvent(\"BAG_UPDATE_DELAYED\")");
  assert.equal(await savedField(wow, "saved.bank[2592]"), 10);
  await wow.run("fireEvent(\"MAIL_INBOX_UPDATE\")");
  assert.equal(await savedField(wow, "saved.mail == nil"), true);
  await wow.run("fireEvent(\"MAIL_SHOW\"); fireEvent(\"MAIL_INBOX_UPDATE\")");
  assert.equal(await savedField(wow, "saved.mail[4306]"), 12);
  assert.equal(await savedField(wow, "saved.mailReadAt"), await wow.run("return time()"));
  await wow.run("player.inbox = {}; fireEvent(\"MAIL_INBOX_UPDATE\")");
  assert.equal(await savedField(wow, "next(saved.mail) == nil"), true);
  wow.close();
});

test("each bag slot is looked at once per change, and a read that fails halfway keeps the saved bags", async function readsEachSlotOnce() {
  const wow = await playedCharacter();
  await wow.run([
    "player.containerSlots[0] = 16",
    "player.containers[0] = { [1] = { itemID = 2589, stackCount = 20 } }",
    "slotReads = 0; readSlot = C_Container.GetContainerItemInfo",
    "C_Container.GetContainerItemInfo = function(bag, slot) slotReads = slotReads + 1; return readSlot(bag, slot) end",
    "fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"BAG_UPDATE_DELAYED\")"
  ].join("; "));
  assert.equal(await wow.run("return slotReads"), 16);
  await wow.run("C_Container.GetContainerItemInfo = function(bag, slot) if slot > 1 then error(\"slot unreadable\") end return { itemID = 2592, stackCount = 1 } end; fireEvent(\"BAG_UPDATE_DELAYED\")");
  assert.equal(await savedField(wow, "saved.bags[2589]"), 20);
  assert.equal(await savedField(wow, "saved.bags[2592] == nil"), true);
  assert.match(String(await wow.run("return UpgradinatorDB.failedReads.bags")), /slot unreadable/);
  wow.close();
});

test("what waits in a cash-on-delivery letter counts only once it's paid, and a mailbox that can't be read keeps the last reading and its time", async function leavesOutUnpaidMail() {
  const wow = await playedCharacter();
  await wow.run("player.equipLocations[100] = \"INVTYPE_HEAD\"; player.inbox = { { { itemID = 4306, count = 12 } }, { codAmount = 50000, { itemID = 4306, count = 20 }, { itemID = 100, count = 1, link = \"helm\" } } }");
  await wow.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"MAIL_SHOW\"); fireEvent(\"MAIL_INBOX_UPDATE\")");
  assert.equal(await savedField(wow, "saved.mail[4306]"), 12);
  assert.equal(await savedField(wow, "saved.mail[100] == nil and saved.mailLinks[100] == nil"), true);
  await wow.run("player.inbox[2].codAmount = 0; fireEvent(\"MAIL_INBOX_UPDATE\")");
  assert.equal(await savedField(wow, "saved.mail[4306]"), 32);
  assert.equal(await savedField(wow, "saved.mailLinks[100][1]"), "helm");
  const readAt = await savedField(wow, "saved.mailReadAt");
  await wow.run("advanceTime(60); player.inbox = {}; GetInboxNumItems = nil; fireEvent(\"MAIL_INBOX_UPDATE\")");
  assert.equal(await savedField(wow, "saved.mail[4306]"), 32);
  assert.equal(await savedField(wow, "saved.mailReadAt"), readAt);
  wow.close();
});

const SUFFIX_PANTS_LINK = "|cnIQ2:|Hitem:7431::::::::22:1490::1:1:12757:1:28:5253:::::|h[Twilight Pants of Fiery Wrath]|h|r";
const SUFFIX_PANTS_OTHER_LINK = "|cnIQ2:|Hitem:7431::::::::22:1490::1:1:12758:1:28:5253:::::|h[Twilight Pants of the Owl]|h|r";

test("gear links are saved per item from the bags, and from the bank and the mailbox while they're open; other items get no link", async function gearLinksAreSaved() {
  const wow = await playedCharacter();
  await wow.run([
    "player.equipLocations[7431] = \"INVTYPE_LEGS\"",
    "player.equipLocations[4500] = \"INVTYPE_BAG\"",
    "player.containerSlots[0] = 16",
    "player.containers[0] = { [1] = { itemID = 7431, stackCount = 1, hyperlink = \"" + SUFFIX_PANTS_LINK.replace(/"/g, "\\\"") + "\" }, [2] = { itemID = 2589, stackCount = 20, hyperlink = \"cloth\" }, [3] = { itemID = 4500, stackCount = 1, hyperlink = \"bag\" }, [4] = { itemID = 7431, stackCount = 1, hyperlink = \"" + SUFFIX_PANTS_LINK.replace(/"/g, "\\\"") + "\" } }",
    "player.containerSlots[-1] = 28",
    "player.containers[-1] = { [1] = { itemID = 7431, stackCount = 1, hyperlink = \"" + SUFFIX_PANTS_OTHER_LINK.replace(/"/g, "\\\"") + "\" } }",
    "player.inbox = { { { itemID = 7431, count = 1, link = \"" + SUFFIX_PANTS_OTHER_LINK.replace(/"/g, "\\\"") + "\" }, { itemID = 2589, count = 5, link = \"cloth\" } } }",
    "fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)"
  ].join("; "));
  assert.equal(await savedField(wow, "#saved.bagLinks[7431]"), 1);
  assert.equal(await savedField(wow, "saved.bagLinks[7431][1]"), SUFFIX_PANTS_LINK);
  assert.equal(await savedField(wow, "saved.bagLinks[2589] == nil and saved.bagLinks[4500] == nil"), true);
  assert.equal(await savedField(wow, "saved.bankLinks == nil and saved.mailLinks == nil"), true);
  await wow.run("fireEvent(\"BANKFRAME_OPENED\"); fireEvent(\"MAIL_SHOW\"); fireEvent(\"MAIL_INBOX_UPDATE\")");
  assert.equal(await savedField(wow, "saved.bankLinks[7431][1]"), SUFFIX_PANTS_OTHER_LINK);
  assert.equal(await savedField(wow, "saved.mailLinks[7431][1]"), SUFFIX_PANTS_OTHER_LINK);
  assert.equal(await savedField(wow, "saved.mailLinks[2589] == nil"), true);
  const characters = parseAddonSave(String(await wow.run("return savedVariablesText(\"UpgradinatorDB\")")).replace(/\n/g, "\r\n"));
  const bagLinks = characters[0].record.bagLinks;
  assert.ok(isLuaTable(bagLinks));
  wow.close();
});

test("gear that isn't bound is saved apart from the bags and the bank, so alts' tradeable gear can count; the mailbox gives no bound flag", async function unboundGearIsSaved() {
  const wow = await playedCharacter();
  const pants = SUFFIX_PANTS_LINK.replace(/"/g, "\\\"");
  const otherPants = SUFFIX_PANTS_OTHER_LINK.replace(/"/g, "\\\"");
  await wow.run([
    "player.equipLocations[7431] = \"INVTYPE_LEGS\"",
    "player.equipLocations[100] = \"INVTYPE_HEAD\"",
    "player.containerSlots[0] = 16",
    "player.containers[0] = { [1] = { itemID = 7431, stackCount = 1, isBound = false, hyperlink = \"" + pants + "\" }, [2] = { itemID = 100, stackCount = 1, isBound = true, hyperlink = \"helm\" }, [3] = { itemID = 2589, stackCount = 20, isBound = false, hyperlink = \"cloth\" } }",
    "player.containerSlots[-1] = 28",
    "player.containers[-1] = { [1] = { itemID = 7431, stackCount = 1, isBound = false, hyperlink = \"" + otherPants + "\" }, [2] = { itemID = 100, stackCount = 1, isBound = true, hyperlink = \"helm\" } }",
    "fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)"
  ].join("; "));
  assert.equal(await savedField(wow, "saved.bagUnboundLinks[7431][1]"), SUFFIX_PANTS_LINK);
  assert.equal(await savedField(wow, "saved.bagUnboundLinks[100] == nil and saved.bagUnboundLinks[2589] == nil"), true, "bound gear and materials aren't kept");
  assert.equal(await savedField(wow, "saved.bagLinks[100][1]"), "helm", "every gear link is still saved for the character's own suffixes");
  assert.equal(await savedField(wow, "saved.bankUnboundLinks == nil"), true);
  await wow.run("fireEvent(\"BANKFRAME_OPENED\")");
  assert.equal(await savedField(wow, "saved.bankUnboundLinks[7431][1]"), SUFFIX_PANTS_OTHER_LINK);
  assert.equal(await savedField(wow, "saved.bankUnboundLinks[100] == nil"), true);
  const characters = parseAddonSave(String(await wow.run("return savedVariablesText(\"UpgradinatorDB\")")).replace(/\n/g, "\r\n"));
  assert.ok(isLuaTable(characters[0].record.bagUnboundLinks));
  assert.ok(isLuaTable(characters[0].record.bankUnboundLinks));
  wow.close();
});

test("the weapon types a character has trained are saved by their proficiency spells after the loading screen, and a read that finds none keeps the last", async function weaponSpellsAreSaved() {
  const wow = await playedCharacter();
  await wow.run("player.knownSpells = { [198] = true, [227] = true, [1180] = true }");
  await wow.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  assert.equal(await savedField(wow, "table.concat(saved.weaponSpells, \",\")"), "198,227,1180");
  await wow.run("player.knownSpells = {}; fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  assert.equal(await savedField(wow, "table.concat(saved.weaponSpells, \",\")"), "198,227,1180");
  const characters = parseAddonSave(String(await wow.run("return savedVariablesText(\"UpgradinatorDB\")")).replace(/\n/g, "\r\n"));
  assert.ok(isLuaTable(characters[0].record.weaponSpells));
  wow.close();
});

for (const event of ["SPELLS_CHANGED", "SKILL_LINES_CHANGED"]) {
  test("a weapon type trained at a weapon master is saved two seconds after the last " + event + ", without another loading screen", async function savesTrainedWeapon() {
    const wow = await playedCharacter();
    await wow.run("player.knownSpells = { [1180] = true }; fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
    await wow.run("spellReads = 0; isKnown = C_SpellBook.IsSpellKnown; C_SpellBook.IsSpellKnown = function(spellId) if spellId == 227 then spellReads = spellReads + 1 end return isKnown(spellId) end");
    await wow.run("player.knownSpells = { [227] = true }; fireEvent(\"" + event + "\"); advanceTime(1); fireEvent(\"" + event + "\"); advanceTime(1)");
    assert.equal(await savedField(wow, "table.concat(saved.weaponSpells, \",\")"), "1180");
    await wow.run("advanceTime(1)");
    assert.equal(await savedField(wow, "table.concat(saved.weaponSpells, \",\")"), "1180,227");
    assert.equal(await wow.run("return spellReads"), 1);
    wow.close();
  });
}

test("the character's race ID is saved with its race name", async function raceIdIsSaved() {
  const wow = await playedCharacter();
  await wow.run("player.race = \"Windshaper Skyborne\"; player.raceFile = \"Skyborne\"; player.raceId = 96; fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  assert.equal(await savedField(wow, "saved.character.raceId"), 96);
  assert.equal(await savedField(wow, "saved.character.raceName"), "Windshaper Skyborne");
  wow.close();
});

test("a mail sent with items is kept once the game confirms it, a failed one isn't, and sends older than 30 days drop off", async function keepsSentMail() {
  const wow = await playedCharacter();
  await wow.run("fireEvent(\"PLAYER_LOGIN\")");
  await wow.run("player.sendSlots = { { itemID = 2589, count = 20 }, nil, { itemID = 2589, count = 5 } }; SendMail(\"Mira Stonebrook\", \"cloth\", \"\"); player.sendSlots = {}; fireEvent(\"MAIL_SEND_SUCCESS\")");
  assert.equal(await savedField(wow, "saved.sentMail[1].to"), "Mira Stonebrook");
  assert.equal(await savedField(wow, "saved.sentMail[1].items[2589]"), 25);
  assert.equal(await savedField(wow, "saved.sentMail[1].at"), await wow.run("return time()"));
  await wow.run("player.sendSlots = { { itemID = 2592, count = 3 } }; SendMail(\"Pell\", \"\", \"\"); fireEvent(\"MAIL_FAILED\"); fireEvent(\"MAIL_SEND_SUCCESS\")");
  await wow.run("player.sendSlots = {}; SendMail(\"Pell\", \"hello\", \"\"); fireEvent(\"MAIL_SEND_SUCCESS\")");
  assert.equal(await savedField(wow, "#saved.sentMail"), 1);
  await wow.run("advanceTime(30 * 24 * 60 * 60); player.sendSlots = { { itemID = 2592, count = 3 } }; SendMail(\"Pell\", \"\", \"\"); fireEvent(\"MAIL_SEND_SUCCESS\")");
  assert.equal(await savedField(wow, "#saved.sentMail"), 1);
  assert.equal(await savedField(wow, "saved.sentMail[1].to"), "Pell");
  wow.close();
});

test("mailed gear keeps its links with the letter, so its suffix and enchant count before the receiver opens the mailbox", async function keepsLinksOfSentGear() {
  const wow = await playedCharacter();
  await wow.run("player.equipLocations = { [7431] = \"INVTYPE_LEGS\" }; fireEvent(\"PLAYER_LOGIN\")");
  await wow.run("player.sendSlots = { { itemID = 7431, count = 1, link = \"" + SUFFIX_PANTS_LINK + "\" }, { itemID = 2589, count = 5, link = \"cloth\" } }; SendMail(\"Pell\", \"\", \"\"); player.sendSlots = {}; fireEvent(\"MAIL_SEND_SUCCESS\")");
  assert.equal(await savedField(wow, "saved.sentMail[1].links[7431][1]"), SUFFIX_PANTS_LINK);
  assert.equal(await savedField(wow, "saved.sentMail[1].links[2589] == nil"), true, "only gear keeps its link");
  wow.close();
});

const LEATHERWORKING_WINDOW = [
  "player.openProfession = { professionName = \"Lederverarbeitung\", professionID = 165, skillLevel = 170, maxSkillLevel = 225 }",
  "player.recipes = { { recipeID = 1, learned = true, skillLineAbilityID = 2149 }, { recipeID = 2, learned = false, skillLineAbilityID = 2152 } }",
  "fireEvent(\"PLAYER_LOGIN\")"
].join("; ");

test("recipes are read on every update of a profession window, so the last read wins when you switch windows", async function recipesAreReadOnEvery() {
  const wow = await playedCharacter();
  await wow.run(LEATHERWORKING_WINDOW + "; fireEvent(\"TRADE_SKILL_LIST_UPDATE\")");
  await wow.run("player.openProfession = { professionName = \"Kochkunst\", professionID = 185, skillLevel = 225, maxSkillLevel = 225 }; fireEvent(\"TRADE_SKILL_LIST_UPDATE\")");
  assert.equal(await savedField(wow, "saved.professions[2].recipeIds[1]"), 2149);
  await wow.run("player.recipes = { { recipeID = 9, learned = true, skillLineAbilityID = 1535 } }; fireEvent(\"TRADE_SKILL_LIST_UPDATE\")");
  assert.equal(await savedField(wow, "#saved.professions[2].recipeIds"), 1);
  assert.equal(await savedField(wow, "saved.professions[2].recipeIds[1]"), 1535);
  assert.equal(await savedField(wow, "saved.professions[2].skillLineId"), 185);
  assert.equal(await savedField(wow, "saved.professions[1].recipeIds[1]"), 2149);
  wow.close();
});

test("a talent change just before a group switch waits for the switch's own read", async function aTalentChangeBeforeASwitch() {
  const wow = await playedCharacter();
  await wow.run(TWO_TALENT_GROUPS);
  await wow.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  await wow.run("fireEvent(\"TRAIT_CONFIG_UPDATED\"); advanceTime(4); talentState.activeGroup = 2; fireEvent(\"ACTIVE_TALENT_GROUP_CHANGED\"); advanceTime(1)");
  let saved = await savedCharacter(wow);
  assert.equal(saved.talents?.activeGroup, 1);
  await wow.run("talentState.meleeHit = 0; advanceTime(4)");
  saved = await savedCharacter(wow);
  assert.equal(saved.talents?.activeGroup, 2);
  assert.deepEqual(saved.talents?.groups?.[1].hit, { melee: 0, spell: 0 });
  wow.close();
});

const TWO_PROFESSIONS = [
  "UpgradinatorRecipeSpells = { [165] = { 2149, 2149, 2153, 2152, 9001, 2160 }, [185] = { 2538, 1535 } }",
  "player.knownSpells = { [2153] = true, [2538] = true }",
  "GetProfessions = function() return 1, 2 end",
  "GetProfessionInfo = function(index) if index == 1 then return \"Lederverarbeitung\", 0, 170, 225, 0, 0, 165 end return \"Kochkunst\", 0, 225, 225, 0, 0, 185 end"
].join("; ");

test("known recipes are read from the spell list at login and added to what a profession window read", async function knownRecipesFromSpells() {
  const wow = await playedCharacter();
  await wow.run(TWO_PROFESSIONS);
  await wow.run(LEATHERWORKING_WINDOW + "; fireEvent(\"TRADE_SKILL_LIST_UPDATE\")");
  await wow.run("fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  assert.equal(await savedField(wow, "saved.professions[1].skillLineId"), 165);
  assert.equal(await savedField(wow, "table.concat(saved.professions[1].recipeIds, \",\")"), "2149,2152");
  assert.equal(await savedField(wow, "table.concat(saved.professions[2].recipeIds, \",\")"), "1535");
  await wow.run("player.knownSpells[9001] = true; fireEvent(\"NEW_RECIPE_LEARNED\")");
  assert.equal(await savedField(wow, "table.concat(saved.professions[1].recipeIds, \",\")"), "2149,2152,2160");
  wow.close();
});

test("a spell list that fails to read keeps the window's recipes, and a skill-up keeps the saved recipes without a scan", async function spellListFailureKeepsRecipes() {
  const wow = await playedCharacter();
  await wow.run(TWO_PROFESSIONS);
  await wow.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  await wow.run(LEATHERWORKING_WINDOW + "; fireEvent(\"TRADE_SKILL_LIST_UPDATE\"); C_SpellBook.IsSpellKnown = function() error(\"broken\") end; fireEvent(\"NEW_RECIPE_LEARNED\")");
  assert.equal(await savedField(wow, "table.concat(saved.professions[1].recipeIds, \",\")"), "2149");
  await wow.run("scans = 0; C_SpellBook.IsSpellKnown = function() scans = scans + 1; return true end; fireEvent(\"SKILL_LINES_CHANGED\")");
  assert.equal(await wow.run("return scans"), 0);
  wow.close();
});

test("a profession window the game gives no name is not saved", async function aProfessionWindowTheGame() {
  const wow = await playedCharacter();
  await wow.run(LEATHERWORKING_WINDOW + "; player.openProfession = { professionName = \"\", professionID = 0 }; fireEvent(\"TRADE_SKILL_LIST_UPDATE\")");
  assert.equal(await savedField(wow, "saved.professions == nil"), true);
  wow.close();
});

test("the planner reads what the addon saves", async function thePlannerReadsWhatThe() {
  const wow = await playedCharacter();
  await wow.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(5)");
  const text = await wow.run("return savedVariablesText(\"UpgradinatorDB\")");
  assert.ok(typeof text === "string");
  const characters = parseAddonSave(text);
  assert.equal(characters.length, 1);
  assert.equal(characters[0].displayName, "Testa Hero");
  const record = characters[0].record;
  assert.equal(record.level, 44);
  const completed = record.completedQuestIds;
  assert.ok(isLuaTable(completed));
  assert.deepEqual(Object.values(completed), [2, 25]);
  const equipment = record.equipment;
  assert.ok(isLuaTable(equipment));
  assert.equal(equipment.HEAD, HELM_LINK);
  wow.close();
});
