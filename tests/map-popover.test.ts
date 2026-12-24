import test from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { resetPlanner } from "./helpers/realm.ts";
import { buildToc, encodeBase64, tocLine } from "./helpers/cbor.ts";
import { buildQuestieDetails, questStarterFor } from "../web/src/questie.ts";
import type { QuestieDetails } from "../web/src/questie.ts";
import { dungeonEntrance, enableMapPopovers, mapZone, placeForSource } from "../web/src/ui/map-popover.ts";
import { dungeonZoneIn } from "../web/src/dungeon-places.ts";
import { mapTargetAttributes, placeMapAttributes, zoneChoiceAttributes, zoneMapAttributes } from "../web/src/ui/map-target.ts";
import { waypointText } from "../web/src/ui/quest-steps.ts";
import { sourcePlace } from "../web/src/ui/upgrade-card.ts";
import { state } from "../web/src/state.ts";
import type { GuideZone, ItemSource } from "../web/src/types.ts";

const ZONES = { 17: "The Barrens", 440: "Tanaris", 1176: "Zul'Farrak" };
const QUEST_ID = 1;
const DROP_ITEM = 200;
const VENDOR_ITEM = 300;
const BOSS_ITEM = 400;
const ZUL_FARRAK_ENTRANCE = { zone: "Tanaris", x: 39.2, y: 21.3 };

function setMaps(): void {
  window.FOREVER_MAPS = {
    continents: { Kalimdor: { uiMapId: 1414 } },
    zones: {
      "The Barrens": { continent: "Kalimdor", uiMapId: 1413, rectangle: [0.375, 0.5, 0.625, 0.75] },
      "Tanaris": { continent: "Kalimdor", uiMapId: 1446, rectangle: [0.25, 0.5, 0.75, 1] }
    }
  };
}

function questieWithSources(): QuestieDetails {
  const toc = buildToc([
    tocLine("Quest-1-S", encodeBase64({ 1: "Bandit Trouble", 5: 20, 17: 17 })),
    tocLine("Quest-1-2", encodeBase64([[10]])),
    tocLine("Quest-2-S", encodeBase64({ 1: "Friend of the Library", 5: 20, 17: 17 })),
    tocLine("Quest-2-2", encodeBase64([[11, 12, 10]])),
    tocLine("Npc-11-S", encodeBase64({ 1: "Owen Thadd", 9: 440, 13: "H" })),
    tocLine("Npc-12-S", encodeBase64({ 1: "Garion Wendell", 9: 17, 13: "A" })),
    tocLine("Npc-10-S", encodeBase64({ 1: "Mira Dunwell", 9: 17 })),
    tocLine("Npc-10-7", encodeBase64({ 17: [[65, 21]] })),
    tocLine("Item-200-2", encodeBase64([77])),
    tocLine("Npc-77-S", encodeBase64({ 1: "Sandscale Raider", 4: 44, 5: 45, 9: 440 })),
    tocLine("Npc-77-7", encodeBase64({ 440: [[60, 40]] })),
    tocLine("Item-300-14", encodeBase64([55])),
    tocLine("Npc-55-S", encodeBase64({ 1: "Torvan Ashgrip", 9: 17, 13: "H" })),
    tocLine("Npc-55-7", encodeBase64({ 17: [[45, 58]] })),
    tocLine("Item-400-2", encodeBase64([2])),
    tocLine("Npc-2-S", encodeBase64({ 1: "Chief Ukorz", 4: 48, 5: 48, 6: 3, 9: 1176 })),
    tocLine("Npc-2-7", encodeBase64({ 1176: [[30, 40]] }))
  ]);
  const details = buildQuestieDetails(toc, [DROP_ITEM, VENDOR_ITEM, BOSS_ITEM], ZONES, []);
  details.dungeonEntrances = { "Zul'Farrak": ZUL_FARRAK_ENTRANCE };
  return details;
}

function setUp(): QuestieDetails {
  const { state } = resetPlanner();
  setMaps();
  state.questie = questieWithSources();
  return state.questie;
}

function guideZone(name: string, dungeons: string[]): GuideZone {
  return {
    name: name, tier: "S", minLevel: 10, maxLevel: 50, faction: "both", note: "",
    dungeons: dungeons.map(function dungeonNamed(dungeonName) {
      return { name: dungeonName };
    })
  };
}

test("a quest reward shows its quest giver on the zone map", function questGiverOnMap() {
  setUp();
  const place = sourcePlace({ type: "quest", questId: QUEST_ID, quest: "Bandit Trouble", zone: "The Barrens" });
  assert.deepEqual(place, { zone: "The Barrens", x: 65, y: 21, caption: "Quest giver Mira Dunwell, The Barrens (65.0, 21.0)" });
});

test("a quest with a giver per side shows your own side's", function giverOfOwnSide() {
  setUp();
  const quest: ItemSource = { type: "quest", questId: 2, quest: "Friend of the Library", zone: "The Barrens" };
  assert.equal(sourcePlace(quest)?.caption, "Quest giver Owen Thadd, Tanaris");
  state.snapshots["test-hero"].factionType = "ALLIANCE";
  assert.equal(sourcePlace(quest)?.caption, "Quest giver Garion Wendell, The Barrens");
});

test("a drop shows where its creature stands, with the creature named", function dropCreatureOnMap() {
  const details = setUp();
  assert.deepEqual(sourcePlace(details.items[DROP_ITEM].sources[0]), { zone: "Tanaris", x: 60, y: 40, caption: "Sandscale Raider, Tanaris (60.0, 40.0)" });
});

test("a vendor item shows where the vendor stands", function vendorOnMap() {
  const details = setUp();
  assert.deepEqual(sourcePlace(details.items[VENDOR_ITEM].sources[0]), { zone: "The Barrens", x: 45, y: 58, caption: "Torvan Ashgrip, The Barrens (45.0, 58.0)" });
});

test("a dungeon drop shows the dungeon's entrance in the zone outside it", function dungeonAtEntrance() {
  const details = setUp();
  const boss = details.items[BOSS_ITEM].sources[0];
  assert.equal(boss.zone, "Zul'Farrak");
  assert.deepEqual(sourcePlace(boss), { zone: "Tanaris", x: 39.2, y: 21.3, caption: "Zul'Farrak entrance, Tanaris (39.2, 21.3)" });
});

test("a dungeon whose entrance isn't known points at the zone the guide puts it in", function dungeonInGuideZone() {
  const details = setUp();
  details.dungeonEntrances = {};
  const guide = window.ZONE_GUIDE;
  window.ZONE_GUIDE = { tierOrder: ["S"], zones: [guideZone("Tanaris", ["Zul'Farrak"])] };
  assert.deepEqual(placeForSource({ zone: "Zul'Farrak", x: 30, y: 40, npc: "Chief Ukorz" }), { zone: "Tanaris", x: null, y: null, caption: "Zul'Farrak is in Tanaris (entrance not mapped yet)" });
  window.ZONE_GUIDE = guide;
});

test("a dungeon listed by wing finds the entrance of its first wing, and nothing is found without Questie", function dungeonByWing() {
  const { state } = resetPlanner();
  state.questie = questieWithSources();
  state.questie.dungeonEntrances = { "Scarlet Monastery: Graveyard": { zone: "Tirisfal Glades", x: 82.6, y: 33.8 } };
  assert.deepEqual(dungeonEntrance("Scarlet Monastery"), { zone: "Tirisfal Glades", x: 82.6, y: 33.8 });
  assert.equal(dungeonEntrance("Scarlet"), null);
  assert.equal(dungeonEntrance(undefined), null);
  state.questie = null;
  assert.equal(dungeonEntrance("Scarlet Monastery"), null);
});

test("a dungeon Questie lists by another of its names has that entrance", function dungeonByOtherName() {
  const { state } = resetPlanner();
  state.questie = questieWithSources();
  const entrance = { zone: "Swamp of Sorrows", x: 69.7, y: 53.5 };
  state.questie.dungeonEntrances = { "The Temple of Atal'Hakkar": entrance };
  assert.deepEqual(dungeonEntrance("Sunken Temple"), entrance);
  assert.deepEqual(dungeonEntrance("The Temple of Atal'Hakkar"), entrance);
  assert.equal(dungeonEntrance("Zul'Farrak"), null);
});

test("a dungeon part has its instance's entrance and zone", function partOfInstance() {
  const { state } = resetPlanner();
  state.questie = questieWithSources();
  state.questie.dungeonEntrances = { "Scarlet Monastery": { zone: "Tirisfal Glades", x: 82.6, y: 33.8 } };
  assert.deepEqual(dungeonEntrance("Scarlet Library"), { zone: "Tirisfal Glades", x: 82.6, y: 33.8 });
  assert.deepEqual(placeForSource({ zone: "Scarlet Library" }).caption, "Scarlet Library entrance, Tirisfal Glades (82.6, 33.8)");
  assert.equal(dungeonZoneIn(state.questie, "Scarlet Library"), "Tirisfal Glades");
  assert.equal(dungeonZoneIn(state.questie, "Dire Maul (East)"), "Feralas", "the zone the guide names the instance in");
});

test("a dungeon's map caption ends with its note, and one without a note has only its entrance", function dungeonNoteInCaption() {
  const { state } = resetPlanner();
  window.FOREVER_MAPS = { continents: { "Eastern Kingdoms": { uiMapId: 1415 } }, zones: { "Tirisfal Glades": { continent: "Eastern Kingdoms", uiMapId: 1420, rectangle: [0.3, 0.1, 0.6, 0.4] } } };
  state.questie = questieWithSources();
  state.questie.dungeonEntrances = { "Scarlet Monastery": { zone: "Tirisfal Glades", x: 82.6, y: 33.8 } };
  const armory: GuideZone = { name: "Scarlet Armory", tier: "A", minLevel: 36, maxLevel: 39, faction: "both", note: "Most of its quests need outdoor chains first.", isDungeon: true };
  assert.equal(placeMapAttributes(armory)["data-map-caption"], "Scarlet Armory entrance, Tirisfal Glades (82.6, 33.8) · Most of its quests need outdoor chains first.");
  assert.equal(zoneChoiceAttributes(armory)["data-map-zone"], "Tirisfal Glades");
  assert.equal(placeMapAttributes(Object.assign({}, armory, { note: "" }))["data-map-caption"], "Scarlet Armory entrance, Tirisfal Glades (82.6, 33.8)");
});

test("a zone's caption names a split instance with the level its first part opens at", function zoneCaptionNamesInstance() {
  resetPlanner();
  setMaps();
  const feralas = window.ZONE_GUIDE.zones.find(function isFeralas(zone) { return zone.name === "Feralas"; }) as GuideZone;
  assert.ok(String(zoneChoiceAttributes(feralas).title).includes("Dire Maul (54+)"));
});

test("a place without coordinates names only who and the zone", function placeWithoutCoordinates() {
  setUp();
  assert.deepEqual(placeForSource({ zone: "Tanaris", x: null, y: null, npc: "Wandering Trader" }), { zone: "Tanaris", x: null, y: null, caption: "Wandering Trader, Tanaris" });
  assert.deepEqual(placeForSource({ zone: "Tanaris" }), { zone: "Tanaris", x: null, y: null, caption: "Tanaris" });
});

test("a zone with a map gets a hover map with its pin, and a zone without one gets none", function hoverMapAttributes() {
  setUp();
  assert.equal(mapZone("Tanaris")?.uiMapId, 1446);
  assert.equal(mapZone("Zul'Farrak"), null);
  assert.equal(mapZone(undefined), null);
  assert.deepEqual(mapTargetAttributes("Tanaris", 39.2, 21.3, "Zul'Farrak entrance"), { "data-map-zone": "Tanaris", "data-map-x": "39.2", "data-map-y": "21.3", "data-map-caption": "Zul'Farrak entrance" });
  assert.deepEqual(mapTargetAttributes("Tanaris", null, null, ""), { "data-map-zone": "Tanaris" });
  assert.deepEqual(mapTargetAttributes("Zul'Farrak", 30, 40, "Chief Ukorz"), {});
  const maps = window.FOREVER_MAPS;
  Reflect.deleteProperty(window, "FOREVER_MAPS");
  assert.equal(mapZone("Tanaris"), null);
  window.FOREVER_MAPS = maps;
});

test("a zone's map pins the entrances of its own dungeons", function zoneMapPinsEntrances() {
  setUp();
  assert.deepEqual(zoneMapAttributes(guideZone("Tanaris", ["Zul'Farrak", "Unmapped Halls"])), {
    "data-map-zone": "Tanaris",
    "data-map-caption": "Tanaris · Zul'Farrak entrance (39.2, 21.3)",
    "data-map-pins": JSON.stringify([{ x: 39.2, y: 21.3 }])
  });
  assert.deepEqual(zoneMapAttributes(guideZone("The Barrens", ["Zul'Farrak"])), { "data-map-zone": "The Barrens", "data-map-caption": "The Barrens" });
});

test("the /way command names the zone and coordinates with one decimal, and a place without coordinates has none", function wayCommand() {
  const details = setUp();
  const starter = questStarterFor(details, QUEST_ID, "H");
  assert.ok(starter !== null);
  assert.equal(waypointText(starter), "/way The Barrens 65.0 21.0");
  assert.equal(waypointText({ kind: "npc", name: "Wandering Trader", title: "", zone: "Tanaris", x: null, y: null }), "");
});

test("hovering a place shows the continent with the zone's pin and the zone map, and leaving hides it", function hoverShowsMaps() {
  setUp();
  const page = new Window();
  Object.assign(globalThis, { document: page.document });
  enableMapPopovers();
  const place = page.document.createElement("span");
  place.dataset.mapZone = "Tanaris";
  place.dataset.mapX = "25";
  place.dataset.mapY = "50";
  place.dataset.mapCaption = "Sandscale Raider, Tanaris (25.0, 50.0)";
  const outside = page.document.createElement("span");
  page.document.body.append(place, outside);
  place.dispatchEvent(new page.MouseEvent("mouseover", { bubbles: true }));
  const popover = page.document.getElementById("map-popover");
  assert.ok(popover instanceof page.HTMLElement);
  assert.equal(popover.hidden, false);
  const images = Array.from(popover.querySelectorAll("img")).map(function imageSource(image) {
    return image.getAttribute("src");
  });
  assert.deepEqual(images, ["maps/1414.jpg", "maps/1446.jpg"]);
  const markers = Array.from(popover.querySelectorAll(".map-marker")).map(function markerPosition(marker) {
    assert.ok(marker instanceof page.HTMLElement);
    return [marker.style.left, marker.style.top];
  });
  assert.deepEqual(markers, [["37.5%", "75%"], ["25%", "50%"]]);
  assert.equal(popover.querySelector(".map-caption")?.textContent, "Sandscale Raider, Tanaris (25.0, 50.0)");
  place.dispatchEvent(new page.MouseEvent("mouseout", { bubbles: true, relatedTarget: outside }));
  assert.equal(popover.hidden, true);
  const wholeZone = page.document.createElement("span");
  wholeZone.dataset.mapZone = "Tanaris";
  page.document.body.append(wholeZone);
  wholeZone.dispatchEvent(new page.MouseEvent("mouseover", { bubbles: true }));
  const zoneMarker = popover.querySelector(".map-marker-zone");
  assert.ok(zoneMarker instanceof page.HTMLElement);
  assert.deepEqual([zoneMarker.style.left, zoneMarker.style.top], ["50%", "75%"]);
  wholeZone.dispatchEvent(new page.MouseEvent("mouseout", { bubbles: true, relatedTarget: outside }));
  const dungeon = page.document.createElement("span");
  dungeon.dataset.mapZone = "Zul'Farrak";
  page.document.body.append(dungeon);
  dungeon.dispatchEvent(new page.MouseEvent("mouseover", { bubbles: true }));
  assert.equal(popover.hidden, true);
  Reflect.deleteProperty(globalThis, "document");
});
