import { runPublicScript } from "./helpers/globals.ts";
import { resetPlanner } from "./helpers/realm.ts";
import { questieDetails, questieItem, tsmPrices } from "./helpers/fixtures.ts";
import { wowClient } from "./helpers/wow.ts";
import type { WowClient } from "./helpers/wow.ts";
import { FAKE_WINDOWS } from "./helpers/wow-windows.ts";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { auctionAddonFiles } from "../tools/build-auction-addon.ts";
import { luaText } from "../tools/lua-text.ts";
import { addonSnapshot, inventoryOf, savedCharacters } from "../web/src/addon-save.ts";
import type { AddonCharacter } from "../web/src/addon-save.ts";
import { plannedBuys } from "../web/src/buy-and-enchant.ts";
import { itemsInGame } from "../web/src/item-catalog.ts";
import { forgetAllEntries } from "../web/src/keyed-cache.ts";
import { parseLuaValue, tableOf } from "../web/src/lua.ts";
import type { ItemPrice } from "../web/src/price-source.ts";
import { talentSpecsOf } from "../web/src/scoring.ts";
import type { Character, FolderData, ItemSource, QuestieItemDetail, Snapshot, UpgradeOptions } from "../web/src/types.ts";

interface Row {
  slot: string;
  itemId: number;
  [field: string]: unknown;
}

interface List {
  slug: string;
  spec: string;
  playstyle: "questing" | "dungeons";
  usesOtherEnchanters: boolean;
  rows: Row[];
}

const DATA_SCRIPTS = ["items", "item-scan", "later-items", "item-effects", "item-limits", "enchants", "recipes", "crafting-items", "recipe-levels", "quests", "training-costs", "favor-items", "vendor-stock", "vendor-reputations", "zones", "npc-zones"];
const ITEMS_PRICED_ONE_IN = 5;
const DOWNLOADED_AT = 1796000000;
const DUROTAR = 14;
const VENDORS: Record<number, { title: string; friendlyTo: string; zoneId: number | null }> = {
  1: { title: "Armor Merchant", friendlyTo: "H", zoneId: DUROTAR },
  2: { title: "Armor Merchant", friendlyTo: "A", zoneId: DUROTAR },
  3: { title: "Black Market Dealer", friendlyTo: "AH", zoneId: DUROTAR },
  4: { title: "", friendlyTo: "AH", zoneId: null }
};
const STRANGER = `
UpgradinatorDB.characters["Juniper-Fenwick"] = { level = 20, character = { name = "Juniper", surname = "Fenwick", guid = "Player-1234-0012D690", className = "Mage", classFile = "MAGE", factionGroup = "Horde" }, gameRules = { pvp = false }, equipment = {} }
`;

const ADDONS_IN_GAME = `
TSM_API = {}

local PRICE_FIELDS = { DBMinBuyout = "buyNow", DBNumAuctions = "listed", DBMarket = "usual", DBRecent = "usual" }

function TSM_API.GetCustomPriceValue(key, itemString)
  local price = madeUpPrices[tonumber(string.match(itemString, "^i:(%d+)$"))]
  local value = price and price[PRICE_FIELDS[key]]
  if value and value > 0 then
    return value
  end
  return nil, "No value"
end

function TSM_API.GetAuctionDBUpdateTimes()
  return updatedAt, updatedAt
end

local questie = { Item = {}, Npc = {} }

function questie.Item.vendors(itemId)
  return soldBy[itemId]
end

function questie.Item.npcDrops(itemId)
  return droppedBy[itemId]
end

function questie.Item.objectDrops()
  return nil
end

function questie.Item.questRewards()
  return nil
end

function questie.Npc.name()
  return "Trader"
end

function questie.Npc.subName(npcId)
  return vendorNpcs[npcId].title
end

function questie.Npc.friendlyToFaction(npcId)
  return vendorNpcs[npcId].friendlyTo
end

function questie.Npc.zoneID(npcId)
  return vendorNpcs[npcId].zoneId
end

function questie.Npc.spawns(npcId)
  local zoneId = vendorNpcs[npcId].zoneId
  return zoneId and { [zoneId] = { { 50, 50 } } }
end

function GetLibQuestieDB(contract, addonName)
  assert(contract == 8 and addonName == "UpgradinatorAuction")
  return questie
end
`;

let client: WowClient;
let prices: Record<string, ItemPrice>;
const soldBy: Record<string, number[]> = {};
const droppedBy: Record<string, number[]> = {};

function patternIds(): number[] {
  return window.FOREVER_RECIPES.flatMap(function patternOf(recipe) { return recipe.teachingItemId || []; });
}

function tradedItemIds(): number[] {
  return Object.keys(window.FOREVER_CRAFTING_ITEMS).map(Number).concat(window.FOREVER_ITEMS.map(function idOf(item) { return item.id; }), patternIds());
}

function madeUpPrices(): Record<string, ItemPrice> {
  const made: Record<string, ItemPrice> = {};
  for (const itemId of tradedItemIds()) {
    if (itemId % ITEMS_PRICED_ONE_IN === 0 || window.FOREVER_CRAFTING_ITEMS[itemId]) {
      const price = 100 + (itemId * 7919) % 30000;
      made[itemId] = { buyNow: price, usual: Math.round(price * 1.2), listed: 1 + itemId % 9 };
    }
  }
  return made;
}

function makeUpVendors(): void {
  for (const itemId of tradedItemIds()) {
    if (itemId % 3 === 0) {
      soldBy[itemId] = [1 + itemId % 4];
    } else if (itemId % 7 === 0) {
      droppedBy[itemId] = [99];
    }
  }
}

function vendorSource(npcId: number): ItemSource {
  const vendor = VENDORS[npcId];
  let zone = "";
  if (vendor.zoneId !== null) {
    zone = window.FOREVER_ZONES[vendor.zoneId];
  }
  return { type: "vendor", npcId: npcId, npc: "Vendor", title: vendor.title, zone: zone, friendlyTo: vendor.friendlyTo };
}

function questieItems(): Record<string, QuestieItemDetail> {
  const items: Record<string, QuestieItemDetail> = {};
  for (const itemId of Object.keys(soldBy)) {
    items[itemId] = questieItem(soldBy[itemId].map(vendorSource));
  }
  for (const itemId of Object.keys(droppedBy)) {
    items[itemId] = questieItem([{ type: "drop", npcId: 99, npc: "Creature", zone: "Durotar" }]);
  }
  return items;
}

async function openSaves(): Promise<void> {
  await client.load("tools/capture-save.lua");
  await client.run("firstSave = UpgradinatorDB");
  await client.load("tools/capture-save-enchanter.lua");
  await client.run("for name, record in pairs(firstSave.characters) do UpgradinatorDB.characters[name] = record end " + STRANGER);
  await client.run("player.guid = 'Player-1234-0012D688'");
}

async function loadAddon(): Promise<void> {
  const files = auctionAddonFiles();
  await client.run("auctionAddon = {}");
  for (const line of files["UpgradinatorAuction.toc"].split(/\r?\n/)) {
    if (line !== "" && !line.startsWith("##")) {
      await client.run("local function load(...)\n" + files[line] + "\nend\nload('UpgradinatorAuction', auctionAddon)");
    }
  }
}

async function type(command: string): Promise<void> {
  await client.run("SlashCmdList.UPGRADINATORAUCTION('" + command + "') advanceTime(1)");
}

async function shown(): Promise<string> {
  await client.run("answer = shownTexts()");
  return client.get("answer");
}

async function chosen(): Promise<string> {
  await client.run("answer = chosenButtons()");
  return client.get("answer");
}

before(async function startGame() {
  resetPlanner();
  for (const name of DATA_SCRIPTS) {
    runPublicScript("data/" + name + ".js");
  }
  window.FOREVER_ITEMS = itemsInGame(window.FOREVER_ITEMS, window.FOREVER_ITEM_SCAN, window.FOREVER_LATER_ITEMS);
  prices = madeUpPrices();
  makeUpVendors();
  client = await wowClient();
  await client.run(FAKE_WINDOWS);
  await client.run("updatedAt = " + DOWNLOADED_AT + " madeUpPrices = " + luaText(prices) + " soldBy = " + luaText(soldBy) + " droppedBy = " + luaText(droppedBy) + " vendorNpcs = " + luaText(VENDORS));
  await client.run(ADDONS_IN_GAME);
  await openSaves();
  await loadAddon();
});

after(function closeGame() {
  client.close();
});

function siteRow(options: UpgradeOptions): Row {
  const item = options.best.item;
  const buy = options.best.buy!;
  return {
    slot: options.slotDefinition.key, itemId: item.id, suffix: item.suffix?.name, level: options.best.availableLevel, gain: options.best.gain, itemCost: buy.itemCost, wornUntil: buy.wornUntil, worn: buy.worn,
    source: buy.source?.type, enchantId: buy.enchant?.enchantId, enchantCost: buy.enchant?.cost, maker: buy.enchant?.maker.kind
  };
}

function comparable(row: Row): string {
  return Object.keys(row).filter(function isKnown(field) {
    return row[field] !== undefined && row[field] !== null;
  }).sort().map(function fieldText(field) {
    const value = row[field];
    if (typeof value === "number") {
      return field + "=" + Number(value.toPrecision(10));
    }
    return field + "=" + value;
  }).join(" ");
}

function siteFolder(saved: AddonCharacter[]): FolderData {
  const inventory = inventoryOf(saved, function isShown() { return true; });
  return { questie: questieDetails({ items: questieItems() }), tsm: tsmPrices({ prices: prices }), inventory: inventory };
}

test("the addon in game gives the website's list for every character, spec and choice", async function sameLists() {
  await client.run("saveText = savedVariablesText('UpgradinatorDB')");
  const text = client.get<string>("saveText");
  const savedByAddon = savedCharacters(tableOf(parseLuaValue(text.slice(text.indexOf("{")))), "0.9.0");
  const folder = siteFolder(savedByAddon);
  const snapshots = new Map<string, { snapshot: Snapshot; displayName: string }>();
  for (const saved of savedByAddon) {
    snapshots.set(saved.slug, { snapshot: addonSnapshot(saved), displayName: saved.displayName });
  }
  await type("check");
  assert.match(client.printed().join("\n"), /Saved \d+ lists/);
  await client.run("lists = UpgradinatorAuctionDB.lists");
  const lists = Object.values(client.get<List[]>("lists"));
  const expectedLists = ["rowan-ashgrove", "hazel-ashgrove"].reduce(function countLists(count, slug) {
    return count + 4 * talentSpecsOf(snapshots.get(slug)!.snapshot).length;
  }, 0);
  assert.equal(lists.length, expectedLists);
  let rows = 0;
  let fromVendors = 0;
  for (const list of lists) {
    const player = snapshots.get(list.slug)!;
    const character: Character = { slug: list.slug, displayName: player.displayName, hiddenItemIds: [], spec: list.spec, playstyle: list.playstyle };
    forgetAllEntries();
    const expected = (plannedBuys(player.snapshot, character, folder, list.usesOtherEnchanters).allOptions as UpgradeOptions[]).map(siteRow);
    assert.deepEqual(Object.values(list.rows).map(comparable), expected.map(comparable), [list.slug, list.spec, list.playstyle, list.usesOtherEnchanters].join(" "));
    rows += expected.length;
    fromVendors += expected.filter(function isVendor(row) { return row.source === "vendor"; }).length;
  }
  assert.ok(rows > 40, "only " + rows + " rows compared");
  assert.ok(fromVendors > 0, "no row is sold by a vendor");
});

test("a check that fails or is cut off says so in the save", async function checkRecordsProblems() {
  await client.run("workingRun = auctionAddon.check.run auctionAddon.check.run = function() error('no such list') end");
  await type("check");
  await client.run("problem = UpgradinatorAuctionDB.problem auctionAddon.check.run = workingRun");
  assert.match(client.get<string>("problem"), /no such list/);
  assert.match(client.printed().join("\n"), /The check failed: .*no such list/);
  await client.run("SlashCmdList.UPGRADINATORAUCTION('check') problem = UpgradinatorAuctionDB.problem");
  assert.equal(client.get<string>("problem"), "unfinished");
  await client.run("SlashCmdList.UPGRADINATORAUCTION('') advanceTime(1)");
  assert.match(client.printed().at(-2) + client.printed().at(-1)!, /Still working out every list.*Saved \d+ lists/);
});

test("the window lists what to buy for the character you play, and for others of the same faction and ruleset", async function windowShowsLists() {
  await type("");
  const own = await shown();
  assert.match(own, /^Now$/m);
  assert.match(own, /TradeSkillMaster's prices from \d\d:\d\d$/m);
  assert.match(own, /\+\d+%/);
  assert.match(own, /^sold by Trader, Durotar$/m);
  assert.match(own, /Rowan Ashgrove \(30\)\nHazel Ashgrove \(45\)/);
  assert.doesNotMatch(own, /Juniper|Something went wrong|Working it out/);
  assert.match(await chosen(), /Rowan Ashgrove \(30\)/);
  await client.run("hoverFirstItem()");
  assert.equal(typeof client.get("tooltipItem"), "number");
  await client.run("clickButton('Hazel Ashgrove (45)') advanceTime(1)");
  const other = await shown();
  assert.notEqual(other, own);
  assert.match(await chosen(), /Hazel Ashgrove \(45\)/);
  await client.run("clickButton('Dungeons') advanceTime(1)");
  assert.match(await chosen(), /Dungeons/);
  await client.run("tickBox() advanceTime(1)");
  assert.doesNotMatch(await shown(), /Something went wrong|Working it out/);
  await type("");
  assert.equal(await shown(), "");
});

test("the window remembers who you looked at and your choices when it opens again", async function windowRemembers() {
  await type("");
  assert.match(await chosen(), /Hazel Ashgrove \(45\)/);
  assert.match(await chosen(), /Dungeons/);
  await type("");
});

test("the window says what is missing instead of showing an empty list", async function windowSaysWhatIsMissing() {
  await client.run("tsm = TSM_API TSM_API = nil");
  await type("");
  assert.match(await shown(), /TradeSkillMaster isn't running/);
  await type("");
  await client.run("TSM_API = tsm updatedAt = nil");
  await type("");
  assert.match(await shown(), /no prices for this auction house/);
  await type("");
  await client.run("updatedAt = " + DOWNLOADED_AT + " player.guid = 'Player-1234-00000001'");
  await type("");
  assert.match(await shown(), /hasn't saved this character yet/);
  await type("");
});
