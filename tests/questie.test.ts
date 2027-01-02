import test from "node:test";
import assert from "node:assert/strict";
import type { ChainStep } from "../web/src/questie.ts";
import { availableSteps, buildQuestieDetails, decodeCbor, objectiveItemCount, parseDungeonEntrances, questChain, questRequiredItems, questSpawnSets, questStarterFor, trainersById, withDungeonAreas } from "../web/src/questie.ts";

import { buildToc, encodeBase64, tocLine } from "./helpers/cbor.ts";
const zones = { 17: "The Barrens", 1176: "Zul'Farrak", 440: "Tanaris" };
const ALLIANCE_RACES = 77;
const HORDE_RACES = 178;
const SHAMAN = 64;

test("decodes CBOR maps, arrays, strings and integers", function decodesCborMapsArraysStrings() {
  const bytes = Uint8Array.from(Buffer.from(encodeBase64({ 1: "Legionnaire's Band", 9: 53, 2: [14754, 300] }), "base64"));
  const decoded = decodeCbor(bytes);
  assert.ok(decoded !== null && typeof decoded === "object" && !Array.isArray(decoded));
  assert.equal(decoded[1], "Legionnaire's Band");
  assert.equal(decoded[9], 53);
  const list = decoded[2];
  assert.ok(Array.isArray(list));
  assert.deepEqual(Array.from(list), [14754, 300]);
});

test("a quest objective's item count comes from the objective text, a or an or no number meaning one", function readsObjectiveItemCounts() {
  assert.equal(objectiveItemCount("Bring 8 Murloc Fins to Dockmaster Baren in Lakeshire.", "Murloc Fin"), 8);
  const gauntlets = "Bring Malyfous Darkhammer 6 Enchanted Thorium Bars, 2 Essence of Fire, and 4 Star Rubies.";
  assert.equal(objectiveItemCount(gauntlets, "Star Ruby"), 4);
  assert.equal(objectiveItemCount(gauntlets, "Essence of Fire"), 2);
  assert.equal(objectiveItemCount("Bring the Brilliant Gold Ring, a Silver Bar, a Moss Agate, and 30 silver coins.", "Silver Bar"), 1);
  assert.equal(objectiveItemCount("Bring forty Bloodscalp Tusks to Nimboya.", "Bloodscalp Tusk"), 40);
  assert.equal(objectiveItemCount("Gather twenty-five Murloc Fins and fifteen Shiny Scales.", "Murloc Fin"), 25);
  assert.equal(objectiveItemCount("Gather twenty-five Murloc Fins and fifteen Shiny Scales.", "Shiny Scale"), 15);
  assert.equal(objectiveItemCount("Bring a dozen Crisp Spider Meat.", "Crisp Spider Meat"), 12);
  assert.equal(objectiveItemCount("Bring a hundred Silk Cloth.", "Silk Cloth"), 100);
  assert.equal(objectiveItemCount("Bring the Kitten Murloc Fin home.", "Murloc Fin"), 1);
  assert.equal(objectiveItemCount("Bring a Hillman's Cloak, Fine Thread and 10 clumps of Yeti Fur.", "Yeti Fur"), 10);
  assert.equal(objectiveItemCount("Bring a Hillman's Cloak, Fine Thread and 10 clumps of Yeti Fur.", "Fine Thread"), 1);
  assert.equal(objectiveItemCount("Bring a Bolt of Wool.", "Bolt of Woolen Cloth"), null);
  assert.equal(objectiveItemCount("Bring 3 Arcane Crystals.", ""), null);
});

test("a quest's required items are its item objectives with the count its text gives, leaving out items the text doesn't name and items creatures drop", function readsQuestRequiredItems() {
  const toc = buildToc([
    tocLine("Quest-900-10", encodeBase64({ 3: [[5000, ""], [5001, ""], [5002, ""], [5003, ""]] })),
    tocLine("Quest-900-8", encodeBase64(["Bring 3 Arcane Crystals, 8 Murloc Fins and the Sealed Letter to the smith."])),
    tocLine("Item-5000-S", encodeBase64({ 1: "Arcane Crystal" })),
    tocLine("Item-5001-S", encodeBase64({ 1: "Sealed Letter" })),
    tocLine("Item-5002-S", encodeBase64({ 1: "Unnamed Thing" })),
    tocLine("Item-5003-S", encodeBase64({ 1: "Murloc Fin" })),
    tocLine("Item-5003-2", encodeBase64([1234]))
  ]);
  const details = buildQuestieDetails(toc, [], zones, []);
  assert.deepEqual(questRequiredItems(details, 900), [{ itemId: 5000, count: 3 }, { itemId: 5001, count: 1 }]);
  assert.deepEqual(questRequiredItems(details, 901), []);
});

test("lists vendors with their friendliness and derives a vendor-only faction", function listsVendorsWithTheirFriendliness() {
  const toc = buildToc([
    tocLine("Item-100-S", encodeBase64({ 1: "Test Band" })),
    tocLine("Item-100-14", encodeBase64([14754])),
    tocLine("Npc-14754-S", encodeBase64({ 1: "Kelm Hargunth", 9: 17, 12: 1515, 13: "H", 14: "Warsong Supply Officer" }))
  ]);
  const details = buildQuestieDetails(toc, [100], zones, []);
  const item = details.items[100];
  assert.equal(details.version, "9.9.9");
  assert.equal(item.sources[0].type, "vendor");
  assert.equal(item.sources[0].npc, "Kelm Hargunth");
  assert.equal(item.sources[0].npcId, 14754);
  assert.equal(item.sources[0].zone, "The Barrens");
  assert.equal(item.sources[0].factionTemplate, 1515);
  assert.equal(item.vendorFaction, "HORDE");
});

test("a creature Questie has no zone for takes the zone the simulator gives it, and Questie's own zone wins", function aCreatureQuestieHasNo() {
  const toc = buildToc([
    tocLine("Item-400-2", encodeBase64([9018, 2])),
    tocLine("Npc-9018-S", encodeBase64({ 1: "High Interrogator Gerstahn", 4: 52, 5: 52, 6: 1 })),
    tocLine("Npc-2-S", encodeBase64({ 1: "Chief Ukorz", 4: 48, 5: 48, 6: 3, 9: 1176 }))
  ]);
  const withZones = Object.assign({ 1584: "Blackrock Depths" }, zones);
  const details = buildQuestieDetails(toc, [400], withZones, [], { 9018: 1584, 2: 440 });
  const zoneOf: Record<string, string | undefined> = {};
  for (const source of details.items[400].sources) {
    zoneOf[String(source.npc)] = source.zone;
  }
  assert.deepEqual(zoneOf, { "High Interrogator Gerstahn": "Blackrock Depths", "Chief Ukorz": "Zul'Farrak" });
  assert.equal(buildQuestieDetails(toc, [400], withZones, []).items[400].sources.find(function isGerstahn(source) { return source.npcId === 9018; })?.zone, "");
});

test("a creature with only a spawn point, like a vendor, stands in the zone it spawns in", function takesSpawnZone() {
  const toc = buildToc([
    tocLine("Item-400-2", encodeBase64([14233])),
    tocLine("Item-400-14", encodeBase64([14234])),
    tocLine("Npc-14233-S", encodeBase64({ 1: "Ripscale", 4: 39, 5: 39 })),
    tocLine("Npc-14233-7", encodeBase64({ 440: [[42, 55]] })),
    tocLine("Npc-14234-S", encodeBase64({ 1: "Wandering Trader" })),
    tocLine("Npc-14234-7", encodeBase64({ 17: [[20, 30]] }))
  ]);
  const places = buildQuestieDetails(toc, [400], zones, []).items[400].sources.map(function placeOf(source) {
    return [source.type, source.zone, source.x, source.y];
  });
  assert.deepEqual(places, [["vendor", "The Barrens", 20, 30], ["drop", "Tanaris", 42, 55]]);
});

test("a creature Questie has no name for takes the simulator's, and one without any is left nameless, once per zone", function namesCreatures() {
  const toc = buildToc([
    tocLine("Item-400-2", encodeBase64([1, 2, 3, 4, 5])),
    tocLine("Npc-1-S", encodeBase64({ 9: 17 })),
    tocLine("Npc-2-S", encodeBase64({ 9: 17 })),
    tocLine("Npc-3-S", encodeBase64({ 9: 17 })),
    tocLine("Npc-4-S", encodeBase64({ 9: 440 })),
    tocLine("Npc-5-S", encodeBase64({ 1: "Sandscale Raider", 4: 44, 5: 45, 9: 440 }))
  ]);
  const details = buildQuestieDetails(toc, [400], zones, [], {}, [], { 1: "Elder Minderel" });
  const drops = details.items[400].sources.map(function describe(source) {
    return [source.type, source.npc, source.zone, source.count];
  });
  assert.deepEqual(drops, [["drop", "Elder Minderel", "The Barrens", undefined], ["drop", "", "The Barrens", undefined], ["drop", "", "Tanaris", undefined], ["more-drops", undefined, undefined, 2]]);
  assert.equal(buildQuestieDetails(toc, [400], zones, [], {}, [], { 5: "Another Name" }).items[400].sources[2].npc, "Sandscale Raider");
});

test("an item Questie names no creature for takes the boss confirmed in Forever, and Questie's own creatures win", function confirmedBossesFillGaps() {
  const toc = buildToc([
    tocLine("Item-400-2", encodeBase64([2])),
    tocLine("Item-500-3", encodeBase64([161495, 161496])),
    tocLine("Npc-2-S", encodeBase64({ 1: "Chief Ukorz", 4: 48, 5: 48, 6: 3, 9: 1176 })),
    tocLine("Npc-9034-S", encodeBase64({ 1: "Hate'rel", 4: 57, 5: 57, 6: 1 })),
    tocLine("Object-161495-S", encodeBase64({ 1: "Chest of The Seven" })),
    tocLine("Object-161496-S", encodeBase64({ 1: "Secret Safe" }))
  ]);
  const withZones = Object.assign({ 1584: "Blackrock Depths" }, zones);
  const details = buildQuestieDetails(toc, [400, 500, 600, 700], withZones, [], { 9034: 1584 }, [{ npcId: 9034, name: "Chest of The Seven", items: [400, 500, 600] }]);
  function named(itemId: number): string[] {
    return details.items[itemId].sources.map(function describe(source) { return source.type + " " + (source.npc || source.name) + " " + source.zone; });
  }
  assert.deepEqual(named(400), ["drop Chief Ukorz Zul'Farrak"]);
  assert.deepEqual(named(500), ["drop Chest of The Seven Blackrock Depths", "object Secret Safe "]);
  assert.deepEqual(named(600), ["drop Chest of The Seven Blackrock Depths"]);
  assert.equal(details.items[700], undefined);
});

test("puts bosses first among drops and summarises long drop lists as a world drop", function putsBossesFirstAmongDrops() {
  const dropLines = [tocLine("Item-200-2", encodeBase64([1, 2]))];
  dropLines.push(tocLine("Npc-1-S", encodeBase64({ 1: "Trash Mob", 4: 44, 5: 45, 9: 1176 })));
  dropLines.push(tocLine("Npc-2-S", encodeBase64({ 1: "Chief Ukorz", 4: 48, 5: 48, 6: 3, 9: 1176 })));
  const worldIds = [];
  for (let index = 10; index < 30; index += 1) {
    worldIds.push(index);
  }
  dropLines.push(tocLine("Item-300-2", encodeBase64(worldIds)));
  dropLines.push(tocLine("Item-301-2", encodeBase64(worldIds.slice(0, 12))));
  dropLines.push(tocLine("Item-302-2", encodeBase64(worldIds.slice(0, 13))));
  const details = buildQuestieDetails(buildToc(dropLines), [200, 300, 301, 302], zones, []);
  assert.notEqual(details.items[301].sources[0]?.type, "world-drop", "up to 12 creatures are named");
  assert.equal(details.items[302].sources[0].type, "world-drop");
  assert.equal(details.items[200].sources[0].npc, "Chief Ukorz");
  assert.equal(details.items[200].sources[0].npcId, 2);
  assert.equal(details.items[200].sources[0].zone, "Zul'Farrak");
  assert.equal(details.items[300].sources[0].type, "world-drop");
  assert.equal(details.items[300].sources[0].count, 20);
});

test("reads quest level, faction and class restrictions", function readsQuestLevelFactionAnd() {
  const toc = buildToc([
    tocLine("Quest-500-S", encodeBase64({ 1: "Alliance Quest", 4: 30, 5: 35, 6: ALLIANCE_RACES, 17: 17 })),
    tocLine("Quest-501-S", encodeBase64({ 1: "Shaman Quest", 4: 38, 5: 40, 6: HORDE_RACES, 7: SHAMAN, 17: 440 })),
    tocLine("Quest-502-S", encodeBase64({ 1: "Open Quest", 4: 38, 5: 40, 17: 440 })),
    tocLine("Quest-503-S", encodeBase64({ 1: "Shared Quest", 4: 38, 5: 40, 6: ALLIANCE_RACES + HORDE_RACES, 17: 440 }))
  ]);
  const details = buildQuestieDetails(toc, [], zones, [500, 501, 502, 503, 999]);
  assert.equal(details.quests[500].faction, "ALLIANCE");
  assert.equal(details.quests[500].questLevel, 35);
  assert.equal(details.quests[501].faction, "HORDE");
  assert.equal(details.quests[501].classes, SHAMAN);
  assert.equal(details.quests[501].zone, "Tanaris");
  assert.equal(details.quests[502].faction, null);
  assert.equal(details.quests[503].faction, null);
  assert.equal(details.quests[999], undefined);
});

test("a quest Questie files under a class instead of a zone gets the class as its zone, one filed under a profession gets none", function readsClassCategories() {
  const toc = buildToc([
    tocLine("Quest-510-S", encodeBase64({ 1: "Warrior Quest", 4: 50, 5: 52, 17: -81 })),
    tocLine("Quest-511-S", encodeBase64({ 1: "Druid Quest", 4: 50, 5: 52, 17: -263 })),
    tocLine("Quest-512-S", encodeBase64({ 1: "Fishing Quest", 4: 50, 5: 52, 17: -101 })),
    tocLine("Quest-513-S", encodeBase64({ 1: "Unfiled Quest", 4: 50, 5: 52 }))
  ]);
  const details = buildQuestieDetails(toc, [], zones, [510, 511, 512, 513]);
  assert.deepEqual([510, 511, 512, 513].map(function zoneOf(questId) { return details.quests[questId].zone; }), ["Warrior", "Druid", "", ""]);
});

test("reads the quests a quest locks out, the profession skill it needs and the reputation standing it needs", function readsQuestRequirements() {
  const toc = buildToc([
    tocLine("Quest-600-S", encodeBase64({ 1: "Gated Quest", 4: 40, 5: 45, 17: 17 })),
    tocLine("Quest-600-16", encodeBase64([601])),
    tocLine("Quest-600-18", encodeBase64([197, 230])),
    tocLine("Quest-600-19", encodeBase64([87, 9000])),
    tocLine("Quest-601-S", encodeBase64({ 1: "Open Quest", 4: 40, 5: 45, 17: 17 })),
    tocLine("Quest-602-S", encodeBase64({ 1: "Odd Quest", 4: 40, 5: 45, 17: 17 })),
    tocLine("Quest-602-18", encodeBase64([762, 75])),
    tocLine("Quest-602-19", encodeBase64([92, 1500])),
    tocLine("Quest-603-S", encodeBase64({ 1: "Exalted Quest", 4: 40, 5: 45, 17: 17 })),
    tocLine("Quest-603-19", encodeBase64([93, 42999]))
  ]);
  const details = buildQuestieDetails(toc, [], zones, [600, 601, 602, 603]);
  assert.deepEqual(details.quests[600].exclusiveTo, [601]);
  assert.deepEqual(details.quests[600].requiredSkill, { profession: "Tailoring", level: 230 });
  assert.deepEqual(details.quests[600].requiredReputation, { factionId: 87, tier: 5 });
  assert.deepEqual(details.quests[601].exclusiveTo, []);
  assert.equal(details.quests[601].requiredSkill, null);
  assert.equal(details.quests[601].requiredReputation, null);
  assert.equal(details.quests[602].requiredSkill, null);
  assert.deepEqual(details.quests[602].requiredReputation, { factionId: 92, tier: 3 });
  assert.deepEqual(details.quests[603].requiredReputation, { factionId: 93, tier: 7 });
});

test("a quest locked out by its finished either-or partner is not offered", function skipsLockedOutQuests() {
  const toc = buildToc([
    tocLine("Quest-1-S", encodeBase64({ 1: "Through Force", 5: 22, 17: 17 })),
    tocLine("Quest-1-16", encodeBase64([2])),
    tocLine("Quest-2-S", encodeBase64({ 1: "Through Stealth", 5: 20, 17: 17 })),
    tocLine("Quest-2-16", encodeBase64([1])),
    tocLine("Quest-3-S", encodeBase64({ 1: "Escape", 5: 24, 17: 17 })),
    tocLine("Quest-3-13", encodeBase64([1, 2]))
  ]);
  const details = buildQuestieDetails(toc, [], zones, []);
  const chain = questChain(details, 3, "H");
  function stepNames(steps: ChainStep[]): string[] {
    return steps.map(function stepName(step) {
      return step.name;
    });
  }
  assert.deepEqual(stepNames(availableSteps(chain, new Set())), ["Through Force", "Through Stealth"]);
  assert.deepEqual(stepNames(availableSteps(chain, new Set([2]))), ["Escape"]);
});

test("a needed quest counts as done once its either-or partner is done, as Questie counts it", function countsPartnerOfNeededQuest() {
  const toc = buildToc([
    tocLine("Quest-1-S", encodeBase64({ 1: "Felhound Shard", 5: 22, 17: 17 })),
    tocLine("Quest-1-16", encodeBase64([2])),
    tocLine("Quest-2-S", encodeBase64({ 1: "Infernal Shard", 5: 22, 17: 17 })),
    tocLine("Quest-2-16", encodeBase64([1])),
    tocLine("Quest-3-S", encodeBase64({ 1: "Staff Quest", 5: 24, 17: 17 })),
    tocLine("Quest-3-12", encodeBase64([1]))
  ]);
  const details = buildQuestieDetails(toc, [], zones, []);
  const chain = questChain(details, 3, "H");
  assert.deepEqual(availableSteps(chain, new Set([2])).map(function stepName(step) {
    return step.name;
  }), ["Staff Quest"]);
});

test("joins values split into numbered chunks", function joinsValuesSplitIntoNumbered() {
  const encoded = encodeBase64({ 1: "A fairly long item name used to test chunking" });
  const half = Math.floor(encoded.length / 2);
  const toc = buildToc([
    tocLine("Item-700-S", "~2~"),
    tocLine("Item-700-S-1", encoded.slice(0, half)),
    tocLine("Item-700-S-2", encoded.slice(half)),
    tocLine("Item-700-14", encodeBase64([1])),
    tocLine("Npc-1-S", encodeBase64({ 1: "Vendor", 13: "AH" }))
  ]);
  const details = buildQuestieDetails(toc, [700], zones, []);
  assert.equal(details.items[700].sources[0].npc, "Vendor");
});

test("a record that can't be read, or misses a chunk, counts as missing and leaves the rest of Questie as it is", function skipsBrokenRecords() {
  const encoded = encodeBase64({ 1: "A fairly long item name used to test chunking" });
  const toc = buildToc([
    tocLine("Item-100-S", encodeBase64({ 1: "Test Band" })),
    tocLine("Item-100-14", encodeBase64([1])),
    tocLine("Npc-1-S", encodeBase64({ 1: "Vendor", 13: "AH" })),
    tocLine("Item-200-S", encodeBase64({ 1: "Broken Band" })),
    tocLine("Item-200-14", "!!not base64!!"),
    tocLine("Item-300-S", "~2~"),
    tocLine("Item-300-S-1", encoded.slice(0, 10))
  ]);
  const details = buildQuestieDetails(toc, [100, 200, 300], zones, []);
  assert.equal(details.items[100].sources[0].npc, "Vendor");
  assert.equal(details.items[200], undefined);
  assert.equal(details.items[300], undefined);
});

test("decodes half-precision floats used for coordinates", function decodesHalfPrecisionFloatsUsed() {
  assert.equal(decodeCbor(Uint8Array.from([0xf9, 0x3e, 0x00])), 1.5);
  assert.equal(decodeCbor(Uint8Array.from([0xf9, 0xc0, 0x00])), -2);
});

test("orders a quest chain from its first step and finds each quest giver", function ordersAQuestChainFrom() {
  const toc = buildToc([
    tocLine("Quest-1-S", encodeBase64({ 1: "First Step", 5: 40, 17: 17 })),
    tocLine("Quest-1-2", encodeBase64([[10]])),
    tocLine("Quest-2-S", encodeBase64({ 1: "Second Step", 5: 41, 17: 17 })),
    tocLine("Quest-2-13", encodeBase64([1])),
    tocLine("Quest-2-2", encodeBase64([[10]])),
    tocLine("Npc-10-S", encodeBase64({ 1: "Quest Giver", 9: 17, 14: "Fight Promoter" })),
    tocLine("Npc-10-7", encodeBase64({ 17: [[65, 21]] }))
  ]);
  const details = buildQuestieDetails(toc, [], zones, []);
  const chain = questChain(details, 2, "H");
  assert.deepEqual([chain[0].name, chain[1].name], ["First Step", "Second Step"]);
  assert.equal(chain[1].starter?.name, "Quest Giver");
  assert.equal(chain[1].starter?.zone, "The Barrens");
  assert.equal(chain[1].starter?.x, 65);
  assert.equal(chain[1].starter?.y, 21);
});

const DUNGEON_FILE = [
  "local dungeons = {",
  '    [209] = {"Shadowfang Keep",{10014,10015},130,{{130, 44.8, 67.8}}}, -- removed 236, not used by anything',
  '    [718] = {"Wailing Caverns",nil,17,{{17, 46, 36.5}}},',
  '    [1176] = {"Zul\'Farrak",{978},440,{{440, 38.7, 20.1}}}, -- quests are 978',
  '    [1337] = {"Uldaman",{1517,10033},3,{{3, 44.6, 12.1},{3, 65.2, 43.5}}}, -- quests are 1517',
  '    [1477] = {"The Temple of Atal\'Hakkar",{1417},8,{{8, 69.9, 53.5}}}, -- quests are 1417',
  '    [2557] = {"Dire Maul",nil,357,{{357, 59.2, 45.1}}}, -- removed 2577, not used by anything',
  '    [2597] = {"Alterac Valley",nil,36,{(isHorde and {36, 39.5, 80.2}) or {36, 63.6, 58.8}}},',
  '    [3606] = {"Hyjal Summit",nil,440,{{440, 65.7, 49.8}}},',
  '    -- [7307] = {"Upper Blackrock Spire",nil,51,{{51, 34.8, 85.3}, {46, 29.4, 38.3}}}, -- only added in WoD',
  '    [10022] = {"Dire Maul",nil,357,{{357, 62.5,24.9}}}, -- North',
  '    [10026] = {"Dire Maul",nil,357,{{357, 64.8,30.2}}}, -- East',
  '    [16597] = {"Hyjal Summit",nil,616,{{616, 89.6, 32.7}}},',
  '    [16667] = {"The Shaper\'s Terrace",nil,490,{{490, 48, 6.03}}},',
  "}",
  "",
  "if Expansions.Current >= Expansions.Cata then",
  "    dungeons[718][4] = {{17, 38.9, 69.1}} -- Wailing Caverns",
  "    dungeons[1176][4] = {{440, 39.2, 21.3}} -- Zul'Farrak",
  "    dungeons[2557][4] = {{357, 62.1, 30.2}} -- Dire Maul",
  "end"
].join("\r\n");
const DUNGEON_ZONES = { 3: "Badlands", 8: "Swamp of Sorrows", 17: "The Barrens", 130: "Silverpine Forest", 209: "Shadowfang Keep", 357: "Feralas", 440: "Tanaris", 490: "Un'Goro Crater", 616: "Mount Hyjal", 718: "Wailing Caverns", 1176: "Zul'Farrak", 1417: "Sunken Temple", 1477: "The Temple of Atal'Hakkar", 1517: "Uldaman", 2557: "Dire Maul", 16597: "Hyjal Summit", 16985: "The Shaper's Terrace" };

test("a creature's place is worked out once, and reading it as a trainer leaves it as it was", function sharesPlaces() {
  const toc = buildToc([
    tocLine("Quest-1-S", encodeBase64({ 1: "First Step", 5: 40, 17: 17 })),
    tocLine("Quest-1-2", encodeBase64([[10]])),
    tocLine("Quest-2-S", encodeBase64({ 1: "Second Step", 5: 41, 17: 17 })),
    tocLine("Quest-2-2", encodeBase64([[10]])),
    tocLine("Npc-10-S", encodeBase64({ 1: "Drakk Stonehand", 9: 17, 13: "H", 14: "Artisan Leatherworker" })),
    tocLine("Npc-10-7", encodeBase64({ 17: [[13, 43]] }))
  ]);
  const details = buildQuestieDetails(toc, [], zones, []);
  assert.equal(trainersById(details, [10])[0].npcId, 10);
  const first = questStarterFor(details, 1, "H");
  assert.equal(first, questStarterFor(details, 2, "H"));
  assert.deepEqual(first, { kind: "npc", name: "Drakk Stonehand", title: "Artisan Leatherworker", zone: "The Barrens", x: 13, y: 43 });
});

test("a quest's giver is the first one of your side or of no side, and the first of all when your side has none", function findsOwnSideGiver() {
  const toc = buildToc([
    tocLine("Quest-1-S", encodeBase64({ 1: "Library Friend", 5: 40, 17: 17 })),
    tocLine("Quest-1-2", encodeBase64([[10, 11, 12]])),
    tocLine("Quest-2-S", encodeBase64({ 1: "Horde Errand", 5: 41, 17: 17 })),
    tocLine("Quest-2-13", encodeBase64([1])),
    tocLine("Quest-2-2", encodeBase64([[10]])),
    tocLine("Npc-10-S", encodeBase64({ 1: "Horde Giver", 9: 17, 13: "H" })),
    tocLine("Npc-11-S", encodeBase64({ 1: "Alliance Giver", 9: 440, 13: "A" })),
    tocLine("Npc-12-S", encodeBase64({ 1: "Neutral Giver", 9: 440 }))
  ]);
  const details = buildQuestieDetails(toc, [], zones, []);
  function givers(factionLetter: string): (string | undefined)[] {
    return questChain(details, 2, factionLetter).map(function giverOf(step) {
      return step.starter?.name;
    });
  }
  assert.deepEqual(givers("H"), ["Horde Giver", "Horde Giver"]);
  assert.deepEqual(givers("A"), ["Alliance Giver", "Horde Giver"]);
  assert.deepEqual(givers("H"), ["Horde Giver", "Horde Giver"]);
});

test("a quest that starts from an object or an item, which Questie packs without the empty fields before it, names it", function findsObjectAndItemStarts() {
  const toc = buildToc([
    tocLine("Quest-1-S", encodeBase64({ 1: "Grime-Encrusted Ring", 5: 40, 17: 17 })),
    tocLine("Quest-1-2", encodeBase64({ 3: [700] })),
    tocLine("Item-700-S", encodeBase64({ 1: "Dirty Old Ring" })),
    tocLine("Quest-2-S", encodeBase64({ 1: "Wanted: Baron", 5: 41, 17: 17 })),
    tocLine("Quest-2-2", encodeBase64({ 2: [20] })),
    tocLine("Object-20-S", encodeBase64({ 1: "Wanted Poster", 5: 17 }))
  ]);
  const details = buildQuestieDetails(toc, [], zones, []);
  assert.deepEqual(questStarterFor(details, 1, "H"), { kind: "item", name: "Dirty Old Ring", title: "", zone: "", x: null, y: null });
  assert.deepEqual(questStarterFor(details, 2, "H"), { kind: "object", name: "Wanted Poster", title: "", zone: "The Barrens", x: null, y: null });
});

test("a dungeon's entrance is the one in Questie's own table, never one of the later expansions' that Forever doesn't run", function readsForeverEntrances() {
  const entrances = parseDungeonEntrances(DUNGEON_FILE, DUNGEON_ZONES);
  assert.deepEqual(entrances["Zul'Farrak"], { zone: "Tanaris", x: 38.7, y: 20.1 });
  assert.deepEqual(entrances["Wailing Caverns"], { zone: "The Barrens", x: 46, y: 36.5 });
  assert.equal(entrances["Upper Blackrock Spire"], undefined);
});

test("a dungeon Questie lists more than once takes the entrance of the area our zone list knows, and each name we have for it finds it", function readsRepeatedEntrances() {
  const entrances = parseDungeonEntrances(DUNGEON_FILE, DUNGEON_ZONES);
  assert.deepEqual(entrances["Dire Maul"], { zone: "Feralas", x: 59.2, y: 45.1 });
  assert.deepEqual(entrances["Hyjal Summit"], { zone: "Mount Hyjal", x: 89.6, y: 32.7 });
  assert.deepEqual(entrances["The Temple of Atal'Hakkar"], { zone: "Swamp of Sorrows", x: 69.9, y: 53.5 });
  assert.deepEqual(entrances["Sunken Temple"], entrances["The Temple of Atal'Hakkar"]);
  assert.deepEqual(entrances["The Shaper's Terrace"], { zone: "Un'Goro Crater", x: 48, y: 6.03 }, "the zone list has the name under another area");
});

test("an area our zone list lacks takes the name of the dungeon Questie counts it to, when we list that dungeon", function namesDungeonAreas() {
  const named = withDungeonAreas(DUNGEON_ZONES, DUNGEON_FILE);
  assert.equal(named[978], "Zul'Farrak");
  assert.equal(named[1337], "Uldaman");
  assert.equal(named[16667], "The Shaper's Terrace");
  assert.equal(named[1417], "Sunken Temple");
  assert.equal(withDungeonAreas({ 17: "The Barrens" }, DUNGEON_FILE)[1337], undefined);
  assert.deepEqual(withDungeonAreas(DUNGEON_ZONES, ""), DUNGEON_ZONES);
});

test("offers every quest whose prerequisites are done, not just the first open one", function offersEveryQuestWhosePrerequisites() {
  const toc = buildToc([
    tocLine("Quest-1-S", encodeBase64({ 1: "Opening", 5: 36, 17: 17 })),
    tocLine("Quest-2-S", encodeBase64({ 1: "Branch A", 5: 38, 17: 17 })),
    tocLine("Quest-2-12", encodeBase64([1])),
    tocLine("Quest-3-S", encodeBase64({ 1: "Branch B", 5: 38, 17: 17 })),
    tocLine("Quest-3-12", encodeBase64([1])),
    tocLine("Quest-4-S", encodeBase64({ 1: "Finale", 5: 40, 17: 17 })),
    tocLine("Quest-4-12", encodeBase64([2, 3]))
  ]);
  const details = buildQuestieDetails(toc, [], zones, []);
  const chain = questChain(details, 4, "H");
  const names = function stepNames(steps: ChainStep[]): string[] {
    return Array.from(steps).map(function stepName(step) {
      return step.name;
    });
  };
  assert.deepEqual(names(availableSteps(chain, new Set())), ["Opening"]);
  assert.deepEqual(names(availableSteps(chain, new Set([1]))), ["Branch A", "Branch B"]);
  assert.deepEqual(names(availableSteps(chain, new Set([1, 2]))), ["Branch B"]);
  assert.deepEqual(names(availableSteps(chain, new Set([1, 2, 3]))), ["Finale"]);
  assert.deepEqual(names(availableSteps(chain, new Set([1, 2, 3, 4]))), []);
});

test("treats an either-or prerequisite as met when one of them is done", function treatsAnEitherOrPrerequisite() {
  const toc = buildToc([
    tocLine("Quest-1-S", encodeBase64({ 1: "Horde Start", 5: 30, 17: 17 })),
    tocLine("Quest-2-S", encodeBase64({ 1: "Alliance Start", 5: 30, 17: 17 })),
    tocLine("Quest-3-S", encodeBase64({ 1: "Shared Next", 5: 31, 17: 17 })),
    tocLine("Quest-3-13", encodeBase64([1, 2]))
  ]);
  const details = buildQuestieDetails(toc, [], zones, []);
  const hordeChain = questChain(details, 3, "H").filter(function isNotAllianceStart(step) {
    return step.id !== 2;
  });
  assert.equal(availableSteps(hordeChain, new Set([1]))[0].name, "Shared Next");
});

test("reads spawns of creatures in zone 1, which are packed as a plain list", function readsSpawnsOfCreaturesIn() {
  const toc = buildToc([
    tocLine("Item-200-S", encodeBase64({ 1: "Dwarven Boots" })),
    tocLine("Item-200-14", encodeBase64([1238])),
    tocLine("Npc-1238-S", encodeBase64({ 1: "Gamili Frosthide", 9: 1, 13: "A" })),
    tocLine("Npc-1238-7", encodeBase64([[[45, 51]]]))
  ]);
  const source = buildQuestieDetails(toc, [200], { 1: "Dun Morogh" }, []).items[200].sources[0];
  assert.equal(source.zone, "Dun Morogh");
  assert.equal(source.x, 45);
  assert.equal(source.y, 51);
});

test("pins a creature with many spawn points at the most central one, not a stray first one", function pinsACreatureWithMany() {
  const toc = buildToc([
    tocLine("Item-400-S", encodeBase64({ 1: "Roamer's Hammer" })),
    tocLine("Item-400-2", encodeBase64([77])),
    tocLine("Npc-77-S", encodeBase64({ 1: "Roamer", 4: 49, 5: 49, 6: 2, 9: 440 })),
    tocLine("Npc-77-7", encodeBase64({ 440: [[76, 52], [85, 30], [86, 32], [87, 34], [88, 31]] }))
  ]);
  const drop = buildQuestieDetails(toc, [400], zones, []).items[400].sources[0];
  assert.equal(drop.x, 86);
  assert.equal(drop.y, 32);
});

test("reads an entity whose fields are packed as a plain list", function readsAnEntityWhoseFields() {
  const toc = buildToc([
    tocLine("Item-300-S", encodeBase64({ 1: "Zum'rah's Vexing Cane" })),
    tocLine("Item-300-2", encodeBase64([220076])),
    tocLine("Npc-220076-S", encodeBase64(["Witch Doctor Zum'rah", 0, 0, 46, 46, 1, 0, 0, 1176]))
  ]);
  const drop = buildQuestieDetails(toc, [300], zones, []).items[300].sources[0];
  assert.equal(drop.npc, "Witch Doctor Zum'rah");
  assert.equal(drop.minLevel, 46);
  assert.equal(drop.rank, 1);
  assert.equal(drop.zone, "Zul'Farrak");
});

test("finds trainers by NPC ID with their title, faction and where they stand, skipping NPCs Questie lacks", function findsTrainersById() {
  const toc = buildToc([
    tocLine("Npc-1-S", encodeBase64({ 1: "Drakk Stonehand", 9: 17, 13: "H", 14: "Artisan Leatherworker" })),
    tocLine("Npc-1-7", encodeBase64({ 17: [[13, 43]] })),
    tocLine("Npc-2-S", encodeBase64({ 1: "Telonis", 9: 17, 13: "A", 14: "Expert Leatherworker" }))
  ]);
  const details = buildQuestieDetails(toc, [], zones, []);
  const trainers = trainersById(details, [2, 9, 1]);
  assert.deepEqual(trainers.map(function placeOf(trainer) { return [trainer.npcId, trainer.name, trainer.title, trainer.zone, trainer.x, trainer.y, trainer.friendlyTo]; }), [
    [2, "Telonis", "Expert Leatherworker", "The Barrens", null, null, "A"],
    [1, "Drakk Stonehand", "Artisan Leatherworker", "The Barrens", 13, 43, "H"]
  ]);
});

test("keeps a step after an either-or prerequisite locked until one of them is done", function keepsEitherOrStepLocked() {
  const toc = buildToc([
    tocLine("Quest-1-S", encodeBase64({ 1: "Horde Start", 5: 30, 17: 17 })),
    tocLine("Quest-2-S", encodeBase64({ 1: "Alliance Start", 5: 30, 17: 17 })),
    tocLine("Quest-3-S", encodeBase64({ 1: "Shared Next", 5: 31, 17: 17 })),
    tocLine("Quest-3-13", encodeBase64([1, 2]))
  ]);
  const details = buildQuestieDetails(toc, [], zones, []);
  const chain = questChain(details, 3, "H");
  const allianceChain = chain.filter(function isNotHordeStart(step) {
    return step.id !== 1;
  });
  assert.deepEqual(chain.map(function stepId(step) {
    return step.id;
  }), [1, 2, 3]);
  assert.deepEqual(availableSteps(allianceChain, new Set()).map(function stepName(step) {
    return step.name;
  }), ["Alliance Start"]);
  assert.equal(availableSteps(allianceChain, new Set([2]))[0].name, "Shared Next");
});

test("treats an either-or prerequisite outside the chain as met", function treatsOutsideEitherOrAsMet() {
  const toc = buildToc([
    tocLine("Quest-3-S", encodeBase64({ 1: "Shared Next", 5: 31, 17: 17 })),
    tocLine("Quest-3-13", encodeBase64([1, 2]))
  ]);
  const details = buildQuestieDetails(toc, [], zones, []);
  const chain = questChain(details, 3, "H").filter(function isShared(step) {
    return step.id === 3;
  });
  assert.equal(availableSteps(chain, new Set())[0].name, "Shared Next");
});

test("a quest's spawns are its objectives' creatures and objects, an item objective's droppers, and its givers", function readsQuestSpawns() {
  const toc = buildToc([
    tocLine("Quest-1053-S", encodeBase64({ 1: "Cleansing Light", 4: 34, 5: 40 })),
    tocLine("Quest-1053-10", encodeBase64([[[3976], [3977]], [[19283]], [[5535]]])),
    tocLine("Quest-1053-2", encodeBase64([[2425]])),
    tocLine("Quest-1053-3", encodeBase64([[2425]])),
    tocLine("Item-5535-2", encodeBase64([4542])),
    tocLine("Item-5535-3", encodeBase64([650929])),
    tocLine("Quest-7462-S", encodeBase64({ 1: "Hidden Treasure", 4: 56, 5: 60 })),
    tocLine("Quest-7462-2", encodeBase64([[14358]])),
    tocLine("Quest-7462-3", encodeBase64({ 2: [179517] }))
  ]);
  const details = buildQuestieDetails(toc, [], zones, [1053, 7462]);
  assert.deepEqual(questSpawnSets(details, 1053), {
    objectives: [{ creatureIds: [3976], objectIds: [] }, { creatureIds: [3977], objectIds: [] }, { creatureIds: [], objectIds: [19283] }, { creatureIds: [4542], objectIds: [650929] }],
    givers: [{ creatureIds: [2425], objectIds: [] }, { creatureIds: [2425], objectIds: [] }]
  });
  assert.deepEqual(questSpawnSets(details, 7462), {
    objectives: [],
    givers: [{ creatureIds: [14358], objectIds: [] }, { creatureIds: [], objectIds: [179517] }]
  });
  assert.deepEqual(questSpawnSets(details, 99), { objectives: [], givers: [{ creatureIds: [], objectIds: [] }, { creatureIds: [], objectIds: [] }] });
});
