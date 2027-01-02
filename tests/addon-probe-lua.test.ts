import test from "node:test";
import assert from "node:assert/strict";
import { wowClient } from "./helpers/wow.ts";
import type { WowClient } from "./helpers/wow.ts";

const PROBE = "addons/UpgradinatorProbe/UpgradinatorProbe.lua";
const UPGRADE_CHECKS = "addons/UpgradinatorProbe/UpgradeChecks.lua";
const CHECKS = "UpgradinatorProbeDB.upgradeChecks";
const SAVED = "UpgradinatorProbeDB.characters[\"Testa Hero\"]";

async function loggedInProbe(setup: string): Promise<WowClient> {
  const wow = await wowClient();
  await wow.run(setup);
  await wow.load(PROBE);
  await wow.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(20)");
  return wow;
}

const OTHER_PLAYER = [
  "menuEntries = {}; menuHandlers = {}; Menu = {}",
  "function Menu.ModifyMenu(tag, handler) menuHandlers[tag] = handler end",
  "rootMenu = {}; function rootMenu:CreateButton(label, onClick) menuEntries[#menuEntries + 1] = { label = label, onClick = onClick } end",
  "canInspect = true; function CanInspect() return canInspect end",
  "function UnitIsPlayer() return true end; function UnitInParty() return false end; function CheckInteractDistance() return true end; function InCombatLockdown() return false end",
  "inspectRequests = 0; function NotifyInspect() inspectRequests = inspectRequests + 1 end",
  "function C_Item.GetItemStats(link) return { ITEM_MOD_STAMINA_SHORT = #link } end",
  "player.links[5] = \"item:10::\"; player.links[19] = \"item:11::\"",
  "Constants = { TraitConsts = { INSPECT_TRAIT_CONFIG_ID = -1 } }",
  "C_Traits = {}; function C_Traits.GetConfigInfo(configId) return { treeIDs = { 7 } } end",
  "function C_Traits.GetTreeNodes() return { 1, 2 } end; function C_Traits.GetTreeCurrencyInfo() return {} end",
  "function C_Traits.GetNodeInfo(_, nodeId) return { ranksPurchased = nodeId, posX = 2000 + 7000 * (nodeId - 1), entryIDs = {} } end"
].join("\n");

const AUCTION_HOUSE = [
  "function debugprofilestop() return 0 end",
  "Enum.AuctionHouseFilter = { UncommonQuality = 6 }; Enum.AuctionHouseSortOrder = { Buyout = 4 }",
  "function C_Item.GetItemInfoInstant(itemId) return itemId, \"Armor\", \"Mail\", \"INVTYPE_CHEST\", 1, 4, 3 end",
  "function C_Item.GetItemStats(link) return { ITEM_MOD_STAMINA_SHORT = #link } end",
  "function C_Item.RequestLoadItemDataByID() end",
  "C_AuctionHouse = {}; browseQueries = {}; morePages = 0; isFull = false; isReady = true",
  "function C_AuctionHouse.IsThrottledMessageSystemReady() return isReady end",
  "function C_AuctionHouse.HasFullBrowseResults() return isFull end",
  "function C_AuctionHouse.SendBrowseQuery(query) browseQueries[#browseQueries + 1] = query; isFull = false; C_Timer.After(0.2, function() fireEvent(\"AUCTION_HOUSE_BROWSE_RESULTS_UPDATED\") end) end",
  "function C_AuctionHouse.RequestMoreBrowseResults() morePages = morePages + 1; C_Timer.After(0.2, function() isFull = true; fireEvent(\"AUCTION_HOUSE_BROWSE_RESULTS_ADDED\") end) end",
  "function C_AuctionHouse.GetBrowseResults() return { { itemKey = { itemID = 20, itemSuffix = 14300, itemLevel = 15 }, minPrice = 500 }, { itemKey = { itemID = 21, itemSuffix = 0, itemLevel = 16 }, minPrice = 900 } } end",
  "function C_AuctionHouse.GetItemKeyInfo(key) return { itemName = \"Item \" .. key.itemID } end",
  "function C_AuctionHouse.SendSearchQuery(key) if key.itemID == 20 then C_Timer.After(0.2, function() fireEvent(\"ITEM_SEARCH_RESULTS_UPDATED\", key) end) end end",
  "function C_AuctionHouse.GetItemSearchResultInfo(key) return { itemLink = \"item:\" .. key.itemID .. \"::::::::15:::::1:12718\", buyoutAmount = 500 } end"
].join("\n");

async function loggedInChecks(setup: string): Promise<WowClient> {
  const wow = await wowClient();
  await wow.run(setup);
  await wow.load(PROBE);
  await wow.load(UPGRADE_CHECKS);
  await wow.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(20)");
  return wow;
}

test("the probe collects at login without errors and records missing calls as missing", async function probeCollectsAtLogin() {
  const wow = await loggedInProbe("");
  assert.equal(await wow.run("return UpgradinatorProbeDB.probeVersion"), "0.11.0");
  assert.equal(await wow.run("return " + SAVED + ".race.unitRace[1]"), "Tauren");
  assert.equal(await wow.run("return " + SAVED + ".merchantsFavor"), "missing");
  assert.equal(await wow.run("return " + SAVED + ".gameRules.rules.PvPRuleset.value"), 1);
  assert.equal(await wow.run("return " + SAVED + ".weaponSkills.spells.Staves.known.isPlayerSpell"), "missing");
  assert.equal(await wow.run("return " + SAVED + ".weaponSkills.globals.GetNumSkillLines"), "nil");
  assert.ok(wow.printed().some(function mentionsWhatToOpen(line) {
    return line.includes("a trainer and a camp vendor");
  }));
  wow.close();
});

test("the probe keeps a profession's recipe sample across a reload and checks it at the next login", async function probeKeepsRecipeSample() {
  const wow = await loggedInProbe("player.openProfession = { professionName = \"Tailoring\" }; player.recipes = { { recipeID = 2963, learned = true, skillLineAbilityID = 2 }, { recipeID = 3914, learned = false, skillLineAbilityID = 5 } }; function IsPlayerSpell(spellId) return spellId == 2963 end");
  await wow.run("fireEvent(\"TRADE_SKILL_LIST_UPDATE\")");
  assert.equal(await wow.run("return UpgradinatorProbeDB.recipeSamples[\"Testa Hero\"].Tailoring.unlearned[1].recipeId"), 3914);
  await wow.run("fireEvent(\"PLAYER_LOGIN\")");
  assert.equal(await wow.run("return " + SAVED + ".recipesAtLogin.stored.Tailoring[1].known.isPlayerSpell[2]"), true);
  assert.equal(await wow.run("return " + SAVED + ".recipesAtLogin.stored.Tailoring[2].known.isPlayerSpell[2]"), false);
  wow.close();
});

test("the probe reads every trainer service with all filters on and puts the filters back", async function probeReadsTrainer() {
  const wow = await loggedInProbe([
    "trainerFilter = { available = 1, unavailable = 0, used = 0 }",
    "function GetTrainerServiceTypeFilter(name) return trainerFilter[name] end",
    "function SetTrainerServiceTypeFilter(name, value) trainerFilter[name] = value; fireEvent(\"TRAINER_UPDATE\") end",
    "function GetNumTrainerServices() if trainerFilter.unavailable == 1 then return 2 end return 1 end",
    "function GetTrainerServiceInfo(index) return \"Service \" .. index, \"\", \"available\" end",
    "function GetTrainerServiceLevelReq(index) return 10 * index end"
  ].join("\n"));
  await wow.run("fireEvent(\"TRAINER_SHOW\")");
  assert.equal(await wow.run("return " + SAVED + ".trainers[1].services.count"), 2);
  assert.equal(await wow.run("return " + SAVED + ".trainers[1].services.services[2].levelReq[2]"), 20);
  assert.equal(await wow.run("return trainerFilter.unavailable"), 0);
  assert.equal(await wow.run("return trainerFilter.available"), 1);
  wow.close();
});

test("the probe keeps window readings and recipe samples across a reload", async function probeKeepsWindowReadings() {
  const wow = await loggedInProbe("function GetNumTrainerServices() return 1 end; function GetTrainerServiceInfo(index) return \"Service\", \"\", \"available\" end");
  await wow.run("fireEvent(\"TRAINER_SHOW\"); UpgradinatorProbeDB.recipeSamples[\"Testa Hero\"] = { Tailoring = { learned = {}, unlearned = {} } }");
  await wow.load(PROBE);
  await wow.run("fireEvent(\"PLAYER_LOGIN\")");
  assert.equal(await wow.run("return " + SAVED + ".trainers[1].services.count"), 1);
  assert.equal(await wow.run("return type(UpgradinatorProbeDB.recipeSamples[\"Testa Hero\"].Tailoring)"), "table");
  wow.close();
});

test("the probe keeps the worn links at each gear event of the player, and how many quests and factions are listed when a header is folded", async function probeReadsGearEventsAndLists() {
  const wow = await loggedInProbe("player.links[5] = \"plain\"; player.questLog = { { questID = 0, isHeader = true, isCollapsed = false }, { questID = 624 } }");
  await wow.run("player.links[5] = \"enchanted\"; fireEvent(\"UNIT_INVENTORY_CHANGED\", \"target\"); fireEvent(\"UNIT_INVENTORY_CHANGED\", \"player\")");
  assert.equal(await wow.run("return #" + SAVED + ".gearEvents"), 1);
  assert.equal(await wow.run("return " + SAVED + ".gearEvents[1].links[5]"), "enchanted");
  await wow.run("player.questLog = { { questID = 0, isHeader = true, isCollapsed = true } }; advanceTime(4)");
  assert.deepEqual(await wow.run("local reads = " + SAVED + ".listReads; return #reads .. \" \" .. reads[1].quests.entries .. reads[1].quests.folded .. \" \" .. reads[2].quests.entries .. reads[2].quests.folded"), "2 10 01");
  wow.close();
});

test("the probe reads hit again after a talent group switch and keeps only gear from the bags", async function probeReadsTalentsAndBags() {
  const wow = await loggedInProbe([
    "player.containers = { [0] = { { itemID = 10, hyperlink = \"|Hitem:10|h\", isBound = true, quality = 2 }, { itemID = 11, hyperlink = \"|Hitem:11|h\", isBound = false, quality = 1 } } }",
    "function C_Container.GetContainerNumSlots(bag) if bag == 0 then return 2 end return 0 end",
    "function C_Item.GetItemInfoInstant(itemId) if itemId == 10 then return itemId, \"Armor\", \"Cloth\", \"INVTYPE_CHEST\" end return itemId, \"Trade Goods\", \"Cloth\", \"\" end"
  ].join("\n"));
  assert.equal(await wow.run("return #" + SAVED + ".bagGear.gear"), 1);
  assert.equal(await wow.run("return " + SAVED + ".bagGear.gear[1].isBound"), true);
  await wow.run("fireEvent(\"ACTIVE_TALENT_GROUP_CHANGED\"); advanceTime(6)");
  assert.equal(await wow.run("return " + SAVED + ".talentEvents[1].event"), "ACTIVE_TALENT_GROUP_CHANGED");
  assert.equal(await wow.run("return " + SAVED + ".talentEventsLater[1].event"), "ACTIVE_TALENT_GROUP_CHANGED");
  wow.close();
});

test("the probe reads another player's gear and talents from the right-click menu", async function probeInspectsFromMenu() {
  const wow = await loggedInChecks(OTHER_PLAYER);
  await wow.run("menuHandlers.MENU_UNIT_PLAYER(nil, rootMenu, { unit = \"target\", which = \"PLAYER\" }); menuEntries[1].onClick()");
  assert.equal(await wow.run("return inspectRequests"), 1);
  await wow.run("fireEvent(\"INSPECT_READY\", \"Player-1234-FFFFFFFF\"); advanceTime(1)");
  assert.equal(await wow.run("return #" + CHECKS + ".inspects[1].reads"), 0);
  await wow.run("fireEvent(\"INSPECT_READY\", player.guid); advanceTime(6)");
  assert.equal(await wow.run("return #" + CHECKS + ".inspects[1].reads"), 3);
  assert.equal(await wow.run("return " + CHECKS + ".inspects[1].source"), "MENU_UNIT_PLAYER");
  assert.equal(await wow.run("return " + CHECKS + ".inspects[1].facts.inParty[2]"), false);
  assert.equal(await wow.run("return " + CHECKS + ".inspects[1].reads[1].gear[5].link"), "item:10::");
  assert.equal(await wow.run("return table.concat(" + CHECKS + ".inspects[1].reads[3].talents.points, \"/\")"), "1/0/2");
  assert.ok(wow.printed().some(function saysWhatItRead(line) {
    return line.includes("read 1 worn items, talents 1/0/2");
  }));
  assert.equal(await wow.run("return " + CHECKS + ".problems"), null);
  wow.close();
});

test("the probe says so when a player can't be inspected, gives no answer or has no unit in the menu", async function probeSaysInspectFailed() {
  const wow = await loggedInChecks(OTHER_PLAYER);
  await wow.run("canInspect = false; SlashCmdList.UPGRADINATORPROBE(\" Inspect \")");
  assert.equal(await wow.run("return inspectRequests"), 0);
  await wow.run("canInspect = true; SlashCmdList.UPGRADINATORPROBE(\"inspect\"); advanceTime(6)");
  assert.equal(await wow.run("return " + CHECKS + ".inspects[2].timedOut"), true);
  await wow.run("menuHandlers.MENU_UNIT_FRIEND(nil, rootMenu, { which = \"FRIEND\" }); menuEntries[1].onClick()");
  assert.equal(await wow.run("return " + CHECKS + ".menuClicksWithoutUnit[1].tag"), "MENU_UNIT_FRIEND");
  wow.close();
});

test("the probe notes a value the game keeps secret instead of failing on it", async function probeNotesSecrets() {
  const wow = await loggedInChecks(OTHER_PLAYER + "\nfunction issecretvalue(value) return value == \"item:10::\" end");
  await wow.run("SlashCmdList.UPGRADINATORPROBE(\"inspect\"); fireEvent(\"INSPECT_READY\", player.guid); advanceTime(6)");
  assert.equal(await wow.run("return " + CHECKS + ".inspects[1].reads[1].gear[5].link"), "secret");
  assert.equal(await wow.run("return " + CHECKS + ".problems"), null);
  wow.close();
});

test("the probe times three filtered searches and compares an item's stats by key and by listing", async function probeChecksAuctionHouse() {
  const wow = await loggedInChecks(AUCTION_HOUSE);
  await wow.run("SlashCmdList.UPGRADINATORPROBE(\"ah\")");
  assert.equal(await wow.run("return #browseQueries"), 0);
  await wow.run("fireEvent(\"AUCTION_HOUSE_SHOW\"); SlashCmdList.UPGRADINATORPROBE(\"ah\"); advanceTime(30)");
  assert.equal(await wow.run("return #browseQueries"), 3);
  assert.equal(await wow.run("return morePages"), 3);
  assert.equal(await wow.run("return browseQueries[1].filters[1] .. \" \" .. browseQueries[1].itemClassFilters[1].subClassID"), "6 3");
  const entry = CHECKS + ".auctionChecks[1]";
  assert.equal(await wow.run("return " + entry + ".finished"), true);
  assert.equal(await wow.run("return " + entry + ".browses[1].found.withSuffix"), 1);
  assert.equal(await wow.run("return " + entry + ".browses[1].found.kinds[\"INVTYPE_CHEST 4/3\"]"), 2);
  assert.equal(await wow.run("return " + entry + ".itemsToLoad"), 2);
  assert.equal(await wow.run("return #" + entry + ".loading"), 4);
  assert.equal(await wow.run("return #" + entry + ".samples"), 2);
  assert.equal(await wow.run("return " + entry + ".samples[1].listing.itemLink"), "item:20::::::::15:::::1:12718");
  assert.equal(await wow.run("return " + entry + ".samples[1].later.info[2].itemName"), "Item 20");
  assert.equal(await wow.run("return " + entry + ".samples[2].timedOut"), true);
  assert.equal(await wow.run("return " + CHECKS + ".problems"), null);
  wow.close();
});

test("the probe's auction house check stops when the auction house closes or stays busy", async function probeStopsAuctionCheck() {
  const wow = await loggedInChecks(AUCTION_HOUSE);
  await wow.run("fireEvent(\"AUCTION_HOUSE_SHOW\"); SlashCmdList.UPGRADINATORPROBE(\"ah\"); fireEvent(\"AUCTION_HOUSE_CLOSED\"); advanceTime(30)");
  assert.equal(await wow.run("return " + CHECKS + ".auctionChecks[1].stopped"), "the auction house closed");
  await wow.run("isReady = false; fireEvent(\"AUCTION_HOUSE_SHOW\"); SlashCmdList.UPGRADINATORPROBE(\"ah\"); advanceTime(30)");
  assert.equal(await wow.run("return " + CHECKS + ".auctionChecks[2].stopped"), "the auction house stayed busy");
  assert.equal(await wow.run("return #browseQueries"), 1);
  wow.close();
});
