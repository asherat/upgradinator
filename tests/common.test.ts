import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { questieDetails, questieItem, tsmPrices } from "./helpers/fixtures.ts";
import { formatMoney, roundedMoney, iconUrlForItem, isVendorSoldFor, preferredOffer, priceFor, unitCost, vendorDiscountRate, wowheadUrl } from "../web/src/prices.ts";
import { currentSupply } from "../web/src/ui/price-scope.ts";

test("formats copper as gold, silver and copper", function formatsCopper() {
  assert.equal(formatMoney(0), "0c");
  assert.equal(formatMoney(5), "5c");
  assert.equal(formatMoney(1950), "19s 50c");
  assert.equal(formatMoney(203512), "20g 35s 12c");
  assert.equal(formatMoney(100000), "10g");
});

test("short amounts keep gold only from 10g, gold and silver from 1g, everything below", function roundsShortAmounts() {
  assert.equal(roundedMoney(939912), 940000);
  assert.equal(roundedMoney(32310), 32300);
  assert.equal(roundedMoney(32360), 32400);
  assert.equal(roundedMoney(8832), 8832);
  assert.equal(roundedMoney(-213006), -210000);
});

test("prefers the vendor unless the auction house is clearly cheaper", function prefersTheVendor() {
  const vendor = { price: 500, where: "vendor" };
  assert.equal(preferredOffer(vendor, { price: 450, where: "auction house" })?.where, "vendor");
  assert.equal(preferredOffer(vendor, { price: 300, where: "auction house" })?.where, "auction house");
  assert.equal(preferredOffer(null, { price: 300, where: "auction house" })?.where, "auction house");
  assert.equal(preferredOffer(vendor, null)?.where, "vendor");
});

test("applies five percent per Bartering rank, using the selected character's rank", function appliesBartering() {
  const { character, state } = resetPlanner();
  assert.equal(vendorDiscountRate(0), 0);
  assert.equal(Math.round(vendorDiscountRate(2) * 100), 10);
  assert.equal(currentSupply().barteringRank, 0);
  state.snapshots[character.slug] = Object.assign({}, state.snapshots[character.slug], { perks: { Bartering: 2 } });
  assert.equal(currentSupply().barteringRank, 2);
});

test("only counts vendors that are friendly to the character's faction", function countsFriendlyVendors() {
  const questie = questieDetails({ items: { 4291: questieItem([{ type: "vendor", friendlyTo: "A" }]), 2321: questieItem([{ type: "vendor", friendlyTo: "AH" }]) } });
  assert.equal(isVendorSoldFor(questie, 4291, "H"), false);
  assert.equal(isVendorSoldFor(questie, 4291, "A"), true);
  assert.equal(isVendorSoldFor(questie, 2321, "H"), true);
  assert.equal(isVendorSoldFor(questie, 9999, "H"), false);
  assert.equal(isVendorSoldFor(null, 2321, "H"), false);
});

test("an Agent of the Black Market doesn't count as a vendor", function skipsTheBlackMarket() {
  const questie = questieDetails({ items: { 249399: questieItem([{ type: "vendor", friendlyTo: "AH", title: "Agent of the Black Market" }]) } });
  assert.equal(isVendorSoldFor(questie, 249399, "H"), false);
});

test("a trade-camp vendor sells for Merchant's Favor, so it isn't a gold vendor", function skipsFavorVendors() {
  resetPlanner();
  const questie = questieDetails({ items: { 250381: questieItem([{ type: "vendor", friendlyTo: "H", npcId: 248196, title: "Alchemist" }]), 2321: questieItem([{ type: "vendor", friendlyTo: "H", npcId: 3015, title: "Trade Supplies" }]) } });
  assert.equal(isVendorSoldFor(questie, 250381, "H"), false);
  assert.equal(isVendorSoldFor(questie, 2321, "H"), true);
});

test("prices an item at its cheapest listing, or at its market value when nothing is listed", function pricesAnItem() {
  const tsm = tsmPrices({ prices: { 2589: { minBuyout: 120, numAuctions: 4, marketValue: 150 }, 2592: { marketValue: 300 } } });
  assert.deepEqual(priceFor(tsm, 2589), { buyNow: 120, listed: 4, usual: 150 });
  assert.equal(unitCost(tsm, 2589), 120);
  assert.equal(unitCost(tsm, 2592), 300);
  assert.equal(unitCost(tsm, 9999), null);
  assert.equal(unitCost(null, 2589), null);
});

test("links a random-suffix item to its suffix on Wowhead", function linksASuffix() {
  assert.equal(wowheadUrl({ id: 8214 }), "https://www.wowhead.com/forever/item=8214");
  assert.equal(wowheadUrl({ id: 8214, suffix: { bonusId: 12727, name: "of the Owl", stats: {} } }), "https://www.wowhead.com/forever/item=8214?bonus=12727");
});

test("loads icons of items known only to the simulator from Blizzard, by name or by number", function loadsSimulatorIcons() {
  resetPlanner();
  assert.equal(iconUrlForItem({ iconName: "inv_axe_02" }), "https://render.worldofwarcraft.com/forever-eu/icons/56/inv_axe_02.jpg");
  assert.equal(iconUrlForItem({ iconName: "unknown_8382581" }), "https://render.worldofwarcraft.com/forever-eu/icons/56/8382581.jpg");
  assert.equal(iconUrlForItem({}), "https://render.worldofwarcraft.com/forever-eu/icons/56/134400.jpg");
  assert.equal(iconUrlForItem({ icon: 135274 }), "https://render.worldofwarcraft.com/forever-eu/icons/56/135274.jpg");
});
