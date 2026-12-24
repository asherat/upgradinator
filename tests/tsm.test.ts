import test from "node:test";
import assert from "node:assert/strict";
import { parseDisenchantTable, readTsmPrices, tsmItemId } from "../web/src/tsm.ts";

function toBase32(value: number): string {
  return value.toString(32).toUpperCase();
}

const appData = [
  'select(2, ...).LoadData("AUCTIONDB_REGION_STAT","Forever-EU",[[return {downloadTime=1795652983,fields={"itemString","regionMarketValue"},data={{4304,' + toBase32(4500) + '},{4291,' + toBase32(300) + '}}}]]) --<x>',
  'select(2, ...).LoadData("AUCTIONDB_NON_COMMODITY_DATA","PvP-Horde",[[return {downloadTime=1795695716,fields={"itemString","minBuyout","numAuctions","marketValueRecent"},data={{4304,' + toBase32(4000) + ',' + toBase32(40) + ',' + toBase32(4200) + '}}}]]) --<x>',
  'select(2, ...).LoadData("AUCTIONDB_NON_COMMODITY_DATA","PvP-Alliance",[[return {downloadTime=1795695716,fields={"itemString","minBuyout","numAuctions","marketValueRecent"},data={{4304,' + toBase32(99999) + ',1,1}}}]]) --<x>',
  'select(2, ...).LoadData("APP_INFO","Global",[[return {version="1.0.15"}]]) --<x>'
].join("\r\n");

test("reads base-32 prices for the character's ruleset and faction", function readsBase32PricesFor() {
  const result = readTsmPrices(appData, "PvP", "Horde");
  assert.equal(result.scope, "PvP-Horde");
  assert.equal(result.prices[4304].minBuyout, 4000);
  assert.equal(result.prices[4304].numAuctions, 40);
  assert.equal(result.prices[4304].marketValueRecent, 4200);
});

function priceSet(scope: string, minBuyout: number): string {
  return 'select(2, ...).LoadData("AUCTIONDB_NON_COMMODITY_DATA","' + scope + '",[[return {downloadTime=1795695716,fields={"itemString","minBuyout","numAuctions","marketValueRecent"},data={{4304,' + toBase32(minBuyout) + ',1,1}}}]]) --<x>';
}

test("a roleplay character takes its own ruleset's prices, whatever TSM calls it, and never another house's", function roleplayTakesItsOwnPrices() {
  const houses = [priceSet("Normal-Horde", 100), priceSet("PvP-Horde", 200), priceSet("Roleplay-Horde", 300), priceSet("Roleplay PvP-Horde", 400)].join("\r\n");
  assert.equal(readTsmPrices(houses, "RP", "Horde").prices[4304].minBuyout, 300);
  assert.equal(readTsmPrices(houses, "RP-PvP", "Horde").prices[4304].minBuyout, 400);
  assert.equal(readTsmPrices(houses, "PvP", "Horde").prices[4304].minBuyout, 200);
  assert.equal(readTsmPrices(houses, "Normal", "Horde").prices[4304].minBuyout, 100);
  const exact = [priceSet("RP-Horde", 500), priceSet("Roleplay-Horde", 300)].join("\r\n");
  assert.equal(readTsmPrices(exact, "RP", "Horde").prices[4304].minBuyout, 500);
  const withoutRoleplay = [priceSet("Normal-Horde", 100), priceSet("PvP-Horde", 200), priceSet("Roleplay-Alliance", 300)].join("\r\n");
  assert.equal(readTsmPrices(withoutRoleplay, "RP", "Horde").scope, null);
  assert.equal(readTsmPrices(withoutRoleplay, "RP-PvP", "Horde").scope, null);
});

test("leaves out region averages, which mix every ruleset and faction", function leavesOutRegionAveragesWhich() {
  const result = readTsmPrices(appData, "PvP", "Horde");
  assert.equal(result.prices[4304].regionMarketValue, undefined);
  assert.equal(result.prices[4291], undefined);
});

test("reads only the sale rate and daily sales from the region's sale data, never its prices", function readsOnlyTheSaleRate() {
  const withSales = appData + "\r\n" + 'select(2, ...).LoadData("AUCTIONDB_REGION_SALE","Forever-EU",[[return {downloadTime=1795652983,fields={"itemString","regionSale","regionSoldPerDay","regionSalePercent"},data={{4304,' + toBase32(5000) + ',' + toBase32(24765) + ',' + toBase32(381) + '}}}]]) --<x>';
  const result = readTsmPrices(withSales, "PvP", "Horde");
  assert.equal(result.saleRates?.[4304], 0.381);
  assert.equal(result.soldPerDay?.[4304], 24.765);
  assert.equal(result.prices[4304].regionSale, undefined);
  assert.equal(result.prices[4304].minBuyout, 4000);
});

const DISENCHANT_FILE = [
  "local Disenchant = LibTSMData:Init(\"Disenchant\")",
  "DATA.Vanilla = {",
  "	[\"i:10940\"] = {",
  "		sourceInfo = {",
  "			{class = Disenchant.ITEM_CLASSES.ARMOR, quality = 2, minItemLevel = 5, maxItemLevel = 15, matRate = 0.800, minAmount = 1, maxAmount = 2, amountOfMats = 9.000},",
  "		},",
  "	},",
  "}",
  "DATA.Forever = {",
  "	[\"i:10940\"] = { -- Strange Dust",
  "		minLevel = 1,",
  "		sourceInfo = {",
  "			{class = Disenchant.ITEM_CLASSES.ARMOR, quality = 2, minItemLevel = 5, maxItemLevel = 15, matRate = 0.800, minAmount = 1, maxAmount = 2, amountOfMats = 1.200},",
  "			{class = Disenchant.ITEM_CLASSES.WEAPON, quality = 2, minItemLevel = 5, maxItemLevel = 15, matRate = 0.200, minAmount = 1, maxAmount = 2, amountOfMats = 0.300},",
  "		},",
  "	},",
  "	[\"i:10938\"] = { -- Lesser Magic Essence",
  "		sourceInfo = {",
  "			{class = Disenchant.ITEM_CLASSES.ARMOR, quality = 2, minItemLevel = 5, maxItemLevel = 15, matRate = 0.200, minAmount = 1, maxAmount = 2, amountOfMats = 0.300},",
  "		},",
  "	},",
  "}",
  "DATA.Retail = {}"
].join("\r\n");

test("reads TSM's WoW Forever disenchant table and the items that can't be disenchanted", function readsTsmSWowForever() {
  const table = parseDisenchantTable(DISENCHANT_FILE, "NonDisenchantable.All = {\r\n\t[\"i:38\"] = true,\r\n\t[\"i:2105\"] = true,\r\n}");
  assert.deepEqual(table.materials.map(function idOf(material) { return material.itemId; }), [10940, 10938]);
  assert.deepEqual(table.materials[0].sources, [
    { kind: "armor", quality: 2, minItemLevel: 5, maxItemLevel: 15, amount: 1.2 },
    { kind: "weapon", quality: 2, minItemLevel: 5, maxItemLevel: 15, amount: 0.3 }
  ]);
  assert.deepEqual(table.excluded, [38, 2105]);
});

test("ignores another faction's auction house", function ignoresAnotherFactionSAuction() {
  const result = readTsmPrices(appData, "PvP", "Horde");
  assert.notEqual(result.prices[4304].minBuyout, 99999);
});

test("has no prices when the ruleset and faction have no auction house data", function hasNoPricesWhenThe() {
  const result = readTsmPrices(appData, "Normal", "Orcs");
  assert.equal(result.scope, null);
  assert.deepEqual(result.prices, {});
});

test("a file without TSM price data yet has no prices for any auction house", function noPriceDataYet() {
  const result = readTsmPrices("hello\r\nworld", "PvP", "Horde");
  assert.equal(result.scope, null);
  assert.deepEqual(result.prices, {});
});

test("does not borrow another ruleset's auction house for the same faction", function doesNotBorrowAnotherRuleset() {
  const result = readTsmPrices(appData, "Normal", "Horde");
  assert.equal(result.scope, null);
});

test("skips item-level variants and short rows instead of inventing prices", function skipsItemLevelVariantsAnd() {
  assert.equal(tsmItemId("i:285282::i1"), null);
  assert.equal(tsmItemId("i:4304"), 4304);
  const shortRow = 'select(2, ...).LoadData("AUCTIONDB_NON_COMMODITY_DATA","PvP-Horde",[[return {downloadTime=1,fields={"itemString","minBuyout","numAuctions"},data={{4304,' + (4500).toString(32) + '}}}]]) --<x>';
  const result = readTsmPrices(shortRow, "PvP", "Horde");
  assert.deepEqual(Object.keys(result.prices[4304]), ["minBuyout"]);
});

test("leaves an empty field out instead of reading it as a price", function leavesEmptyFieldOut() {
  const withGap = appData + "\r\n" + 'select(2, ...).LoadData("AUCTIONDB_REGION_SALE","Forever-EU",[[return {downloadTime=1795652983,fields={"itemString","regionSale","regionSoldPerDay","regionSalePercent"},data={{4304,,' + toBase32(24765) + ',' + toBase32(381) + '}}}]]) --<x>';
  const result = readTsmPrices(withGap, "PvP", "Horde");
  assert.equal(result.salePrices?.[4304], undefined);
  assert.equal(result.soldPerDay?.[4304], 24.765);
});
