import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/realm.ts";
import { tsmPrices } from "./helpers/fixtures.ts";
import { disenchantValue, moneyBackForCount, moneyBackOf } from "../web/src/money-back.ts";
import type { Supply } from "../web/src/crafting-plan.ts";
import type { DisenchantTable } from "../web/src/tsm.ts";

const VEST = 15100;
const BRACERS = 15101;
const DUST = 10940;
const ESSENCE = 10938;

const TABLE: DisenchantTable = {
  materials: [
    { itemId: DUST, sources: [{ kind: "armor", quality: 2, minItemLevel: 5, maxItemLevel: 15, amount: 1.2 }] },
    { itemId: ESSENCE, sources: [{ kind: "weapon", quality: 2, minItemLevel: 5, maxItemLevel: 15, amount: 0.3 }] }
  ],
  excluded: [9999]
};

interface SupplyOptions {
  prices?: Record<string, Record<string, number>>;
  saleRates?: Record<string, number>;
  soldPerDay?: Record<string, number>;
  salePrices?: Record<string, number>;
  hasEnchanter?: boolean;
}

function supplyWith(options: SupplyOptions): Supply {
  return {
    tsm: tsmPrices({ prices: options.prices || {}, saleRates: options.saleRates || {}, soldPerDay: options.soldPerDay || {}, salePrices: options.salePrices || {} }),
    questie: null,
    factionLetter: "H",
    barteringRank: 0,
    reputations: {},
    stock: [],
    disenchant: TABLE,
    hasEnchanter: options.hasEnchanter !== false,
    usesCooldowns: false
  };
}

function setProducts(): void {
  window.FOREVER_CRAFT_PRODUCTS = { [VEST]: [1860, 1, 30, "armor"], [BRACERS]: [20, 2, 10, "armor"], 9999: [20, 2, 10, "armor"] };
  window.FOREVER_CRAFTING_ITEMS = { [VEST]: { name: "Vest", quality: "COMMON", icon: 1 }, [BRACERS]: { name: "Bracers", quality: "UNCOMMON", icon: 2 } };
}

function price(copper: number): Record<string, number> {
  return { minBuyout: copper, numAuctions: 3, marketValue: copper };
}

test("a craft nobody buys is worth what a vendor pays", function craftNobodyBuys() {
  setProducts();
  const back = moneyBackOf(VEST, supplyWith({ prices: { [VEST]: price(3000) } }), true);
  assert.equal(back.each, 1860);
  assert.equal(back.vendor, 1860);
});

test("selling counts as often as the item sells, and never below disenchant or vendor", function sellingAsOftenAsItSells() {
  setProducts();
  const selling = moneyBackOf(VEST, supplyWith({ prices: { [VEST]: price(3000) }, saleRates: { [VEST]: 0.38 } }), true);
  assert.equal(selling.auction, 2850);
  assert.ok(Math.abs(selling.each - (0.38 * 2850 + 0.62 * 1860)) < 0.001);
  const cheapOnTheAuctionHouse = moneyBackOf(VEST, supplyWith({ prices: { [VEST]: price(1000) }, saleRates: { [VEST]: 0.9 } }), true);
  assert.equal(cheapOnTheAuctionHouse.each, 1860);
});

test("disenchanting counts when one of your characters on that side has Enchanting, at the materials' own sale rate", function disenchanting() {
  setProducts();
  const supply = supplyWith({ prices: { [DUST]: price(100) }, saleRates: { [DUST]: 0.5 } });
  const bracersValue = disenchantValue(BRACERS, supply);
  assert.ok(bracersValue !== null);
  assert.ok(Math.abs(bracersValue - 1.2 * 100 * 0.95 * 0.5) < 0.001);
  assert.ok(Math.abs(moneyBackOf(BRACERS, supply, true).each - 57) < 0.001);
  assert.equal(disenchantValue(BRACERS, supplyWith({ prices: { [DUST]: price(100) }, saleRates: { [DUST]: 0.5 }, hasEnchanter: false })), null);
  assert.equal(disenchantValue(9999, supply), null);
  assert.equal(disenchantValue(VEST, supply), null);
});

test("an item that binds when picked up isn't counted on the auction house", function bindOnPickup() {
  setProducts();
  window.FOREVER_CRAFTING_ITEMS[VEST].bindOnPickup = true;
  const back = moneyBackOf(VEST, supplyWith({ prices: { [VEST]: price(9000) }, saleRates: { [VEST]: 1 } }), true);
  assert.equal(back.auction, null);
  assert.equal(back.each, 1860);
});

test("the auction house takes about a day's sales; the rest goes at disenchant or vendor value", function aDaysSales() {
  setProducts();
  const back = moneyBackOf(VEST, supplyWith({ prices: { [VEST]: price(3000) }, saleRates: { [VEST]: 0.38 }, soldPerDay: { [VEST]: 10 } }), true);
  assert.ok(Math.abs(moneyBackForCount(back, 32) - (10 * back.each + 22 * 1860)) < 0.001);
  assert.ok(Math.abs(moneyBackForCount(back, 4) - 4 * back.each) < 0.001);
});

test("without counting on the auction house, only what a vendor pays counts", function vendorOnly() {
  setProducts();
  const supply = supplyWith({ prices: { [VEST]: price(3000), [DUST]: price(100) }, saleRates: { [VEST]: 1, [DUST]: 1 }, soldPerDay: { [VEST]: 99 } });
  const back = moneyBackOf(VEST, supply, false);
  assert.equal(back.each, 1860);
  assert.equal(back.auction, null);
  assert.equal(moneyBackOf(BRACERS, supply, false).each, 20);
});

test("a sale counts at most at the price the item really sells for in the region", function regionSalePrice() {
  setProducts();
  const back = moneyBackOf(VEST, supplyWith({ prices: { [VEST]: price(13700) }, saleRates: { [VEST]: 1 }, soldPerDay: { [VEST]: 50 }, salePrices: { [VEST]: 6300 } }), true);
  assert.equal(back.auction, 6300 * 0.95);
});
