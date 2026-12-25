import test from "node:test";
import assert from "node:assert/strict";

import type { Item } from "../web/src/types.ts";
import { vendorReputations } from "../tools/build-vendor-reputations.ts";

function itemOf(id: number, name: string, fields?: Partial<Item>): Item {
  return Object.assign({ id: id, name: name, quality: "COMMON", slot: "FEET", itemSubclass: "Cloth", stats: {}, effects: [] }, fields);
}

test("keeps the standing of items whose faction is the vendor's, the reputation faction of each vendor faction, the faction and standing a pattern needs, and the gear that needs a PvP rank", function keepsTheStandingOfItems() {
  const items = [itemOf(19590, "Forest Stalker's Bracers"), itemOf(15411, "Mark of Fordring", { reputationRequirement: { factionId: 529, tier: 5 } }), itemOf(25, "Worn Shortsword")];
  const sparse: Record<string, string>[] = [
    { ID: "19590", MinReputation: "7", MinFactionID: "0" },
    { ID: "15411", MinReputation: "5", MinFactionID: "529" },
    { ID: "25", MinReputation: "0", MinFactionID: "0", RequiredPVPRank: "7" },
    { ID: "99999", MinReputation: "6", MinFactionID: "0", RequiredPVPRank: "7" },
    { ID: "19202", MinReputation: "5", MinFactionID: "576" },
    { ID: "19203", MinReputation: "0", MinFactionID: "0" }
  ];
  const recipes = [
    { id: 1, profession: "Leatherworking", itemId: 19043, quantity: 1, reagents: [], teachingItemId: 19202 },
    { id: 2, profession: "Blacksmithing", itemId: 19051, quantity: 1, reagents: [], teachingItemId: 19203 },
    { id: 3, profession: "Tailoring", itemId: 2996, quantity: 1, reagents: [] }
  ];
  const templates = [{ ID: "1515", Faction: "889" }, { ID: "1514", Faction: "890" }, { ID: "35", Faction: "31" }];
  const factions = [{ ID: "889", Name_lang: "Warsong Outriders", ReputationIndex: "46" }, { ID: "890", Name_lang: "Silverwing Sentinels", ReputationIndex: "47" }, { ID: "31", Name_lang: "Friendly", ReputationIndex: "-1" }];
  assert.deepEqual(vendorReputations(items, recipes, sparse, templates, factions), {
    items: { 19590: 7 },
    templates: { 1515: [889, "Warsong Outriders"], 1514: [890, "Silverwing Sentinels"] },
    patterns: { 19202: [576, 5] },
    pvpRanked: [25]
  });
});

test("takes the standing of Alterac Valley gear from the hand list, until the game files name one", function alteracValleyStandings() {
  const items = [itemOf(19325, "Don Julio's Band"), itemOf(19101, "Whiteout Staff"), itemOf(19083, "Frostwolf Legionnaire's Cloak")];
  const sparse = [
    { ID: "19325", MinReputation: "0", MinFactionID: "0" },
    { ID: "19101", MinReputation: "0", MinFactionID: "0" },
    { ID: "19083", MinReputation: "4", MinFactionID: "0" }
  ];
  assert.deepEqual(vendorReputations(items, [], sparse, [], []).items, { 19325: 7, 19101: 6, 19083: 4 });
});
