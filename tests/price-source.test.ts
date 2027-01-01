import "./helpers/globals.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { asHandle, fakeFile, fakeFolder } from "./helpers/fake-folder.ts";
import { toBase32 } from "./release/fixtures.ts";
import { hasPricesOfAnotherScope, readWowFolder, sourceStatus, useFolderScope, usePriceSource } from "../web/src/folder-data.ts";
import type { AddonFiles, AuctionPrices, PriceSource } from "../web/src/price-source.ts";
import { isListed, unitCost } from "../web/src/prices.ts";
import { TSM_PRICE_SOURCE } from "../web/src/tsm.ts";
import { WOW_FOLDER } from "../web/src/wow-folder.ts";
import type { FileContents } from "../web/src/wow-folder.ts";

const LINEN = 2589;
const WOOL = 2592;
const HORDE = { ruleset: "PvP", faction: "Horde" };
const ALLIANCE = { ruleset: "PvP", faction: "Alliance" };
const NEW_PLACE = "TradeSkillMaster/AppData.lua";
const OLD_PLACE = "TradeSkillMaster_AppHelper/AppData.lua";
const DISENCHANT_PLACE = "TradeSkillMaster/LibTSMData/Destroy/Disenchant.lua";
const EMPTY_FILE = "if (...) ~= \"TradeSkillMaster\" then return end\r\n";

interface CountedFiles extends AddonFiles {
  reads: string[];
}

function addonFiles(contents: Record<string, FileContents>): CountedFiles {
  const reads: string[] = [];
  return {
    reads: reads,
    modifiedAt: async function modifiedAt(addonName, fileName) {
      return contents[addonName + "/" + fileName]?.modifiedAt ?? null;
    },
    read: async function read(addonName, fileName) {
      reads.push(addonName + "/" + fileName);
      return contents[addonName + "/" + fileName] || null;
    }
  };
}

function priceLine(functionName: string, linenPrice: number): string {
  return "select(2, ...)." + functionName + "(\"AUCTIONDB_NON_COMMODITY_DATA\",\"PvP-Horde\",[[return {downloadTime=1795695716,fields={\"itemString\",\"minBuyout\",\"numAuctions\",\"marketValueRecent\"},data={{" + LINEN + "," + toBase32(linenPrice) + "," + toBase32(4) + "," + toBase32(150) + "},{" + WOOL + ",0,0," + toBase32(300) + "}}}]])";
}

function newLayout(linenPrice: number, modifiedAt: number): FileContents {
  return { text: EMPTY_FILE + priceLine("LoadAppData", linenPrice) + "\r\n", modifiedAt: modifiedAt };
}

function oldLayout(linenPrice: number, modifiedAt: number): FileContents {
  return { text: priceLine("LoadData", linenPrice) + " --<x>\r\n", modifiedAt: modifiedAt };
}

async function linenPriceIn(contents: Record<string, FileContents>): Promise<number | null> {
  return unitCost(await TSM_PRICE_SOURCE.readPrices(addonFiles(contents), HORDE, null), LINEN);
}

test("TSM gives prices in the planner's own words: buy now, listed and usual", async function ownWords() {
  const prices = await TSM_PRICE_SOURCE.readPrices(addonFiles({ [NEW_PLACE]: newLayout(120, 1) }), HORDE, null);
  assert.deepEqual(prices?.prices, { [LINEN]: { buyNow: 120, listed: 4, usual: 150 }, [WOOL]: { buyNow: 0, listed: 0, usual: 300 } });
  assert.equal(prices?.scope, "PvP-Horde");
  assert.equal(prices?.downloadedAt, 1795695716000);
  assert.equal(prices?.modifiedAt, 1);
});

test("TSM's prices are read from its own folder, and from its old helper addon for players who haven't updated", async function bothPlaces() {
  assert.equal(await linenPriceIn({ [NEW_PLACE]: newLayout(120, 1) }), 120);
  assert.equal(await linenPriceIn({ [OLD_PLACE]: oldLayout(90, 1) }), 90);
});

test("with both price files, the newest one that holds prices counts", async function newestWithPrices() {
  assert.equal(await linenPriceIn({ [NEW_PLACE]: newLayout(120, 2), [OLD_PLACE]: oldLayout(90, 1) }), 120);
  assert.equal(await linenPriceIn({ [NEW_PLACE]: newLayout(120, 1), [OLD_PLACE]: oldLayout(90, 2) }), 90);
  assert.equal(await linenPriceIn({ [NEW_PLACE]: { text: EMPTY_FILE, modifiedAt: 2 }, [OLD_PLACE]: oldLayout(90, 1) }), 90);
});

test("a price source tells an empty price file from prices of other auction houses and from not installed", async function missingOrEmpty() {
  assert.equal(await TSM_PRICE_SOURCE.readPrices(addonFiles({}), HORDE, null), null);
  const onlyAppInfo = EMPTY_FILE + "select(2, ...).LoadAppData(\"APP_INFO\",\"Global\",[[return {version=\"1.0.19\",lastSync=1798839781,news={}}]])\r\n";
  for (const text of [EMPTY_FILE, onlyAppInfo]) {
    const empty = await TSM_PRICE_SOURCE.readPrices(addonFiles({ [NEW_PLACE]: { text: text, modifiedAt: 1 } }), HORDE, null);
    assert.equal(empty?.isEmpty, true);
    assert.equal(empty?.scope, null);
    assert.deepEqual(empty?.prices, {});
  }
  const ofAnotherHouse = await TSM_PRICE_SOURCE.readPrices(addonFiles({ [NEW_PLACE]: newLayout(120, 1) }), ALLIANCE, null);
  assert.equal(ofAnotherHouse?.isEmpty, false);
  assert.equal(ofAnotherHouse?.scope, null);
});

test("a price source reads a file again only when it changed", async function readsOnce() {
  const contents = { [NEW_PLACE]: newLayout(120, 1) };
  const files = addonFiles(contents);
  const known = await TSM_PRICE_SOURCE.readPrices(files, HORDE, null);
  assert.equal(await TSM_PRICE_SOURCE.readPrices(files, HORDE, known), known);
  assert.deepEqual(files.reads, [NEW_PLACE]);
  contents[NEW_PLACE] = newLayout(130, 2);
  assert.equal(unitCost(await TSM_PRICE_SOURCE.readPrices(files, HORDE, known), LINEN), 130);
});

test("a price source reads the disenchant table once, and has none when it isn't there", async function disenchantTable() {
  const files = addonFiles({ [DISENCHANT_PLACE]: { text: "DATA.Forever = {\r\n\t[\"i:10940\"] = {\r\n\t},\r\n}", modifiedAt: 1 } });
  const table = await TSM_PRICE_SOURCE.readDisenchants(files, null);
  assert.deepEqual(table, { materials: [{ itemId: 10940, sources: [] }], excluded: [], modifiedAt: 1 });
  assert.equal(await TSM_PRICE_SOURCE.readDisenchants(files, table), table);
  assert.equal(await TSM_PRICE_SOURCE.readDisenchants(addonFiles({}), null), null);
});

test("another price source can take TSM's place without any other change", async function swapsSource(context) {
  const { state } = resetPlanner();
  const otherPrices: AuctionPrices = { prices: { [LINEN]: { buyNow: 77, listed: 1, usual: 80 } }, isEmpty: false, scope: "PvP-Horde", downloadedAt: 5 };
  const other: PriceSource = {
    readPrices: async function readPrices() { return otherPrices; },
    readDisenchants: async function readDisenchants() { return null; }
  };
  const loadHandle = WOW_FOLDER.loadHandle;
  context.after(function putBack() {
    usePriceSource(TSM_PRICE_SOURCE);
    WOW_FOLDER.loadHandle = loadHandle;
  });
  WOW_FOLDER.loadHandle = async function gameFolder() {
    return asHandle(fakeFolder("_forever_", { Interface: fakeFolder("Interface", { AddOns: fakeFolder("AddOns", { TradeSkillMaster: fakeFolder("TradeSkillMaster", { "AppData.lua": fakeFile(newLayout(120, 1).text) }) }) }) }));
  };
  let chosen = HORDE;
  useFolderScope({ currentPriceScope: function ofChosen() { return chosen; }, questieItemIds: function none() { return []; }, questieQuestIds: function none() { return []; } });
  await readWowFolder(false);
  assert.equal(unitCost(state.tsm, LINEN), 120);
  usePriceSource(other);
  await readWowFolder(false);
  assert.equal(unitCost(state.tsm, LINEN), 77);
  assert.equal(isListed(state.tsm, LINEN), true);
  assert.equal(sourceStatus("tsm"), "found");
  assert.equal(state.disenchant, null);
  assert.equal(hasPricesOfAnotherScope(), false);
  chosen = ALLIANCE;
  assert.equal(hasPricesOfAnotherScope(), true);
});
