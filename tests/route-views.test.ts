import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { buildToc, encodeBase64, tocLine } from "./helpers/cbor.ts";
import { candidateOf, questieDetails, sampleItem, slotOf } from "./helpers/fixtures.ts";
import { buildQuestieDetails } from "../web/src/questie.ts";
import type { Place, QuestieDetails } from "../web/src/questie.ts";
import { chooseZone } from "../web/src/route.ts";
import type { PendingGap } from "../web/src/route.ts";
import type { Character, GuideZone, ItemSource, RouteLeg, SavedLeg, Snapshot } from "../web/src/types.ts";
import { routeEditor, selectedPlayer } from "../web/src/state.ts";
import type { PairedUpgradeRow, SlotUpgradeRow } from "../web/src/ui/upgrade-rows.ts";
import { sourceLineView } from "../web/src/ui/source-line.ts";
import { questPlaceView, questStepsView } from "../web/src/ui/quest-steps.ts";
import { emptyLevelsView, gapResolverView, routeLegView, routePanelView, zoneChoicesView, zoneChoiceView } from "../web/src/ui/route-views.ts";
import { priorityEntryView } from "../web/src/ui/priority-entry.ts";
import { lastHidden, undoNoticeView } from "../web/src/ui/not-interested.ts";

const WOWHEAD = "https://www.wowhead.com/forever/";
const REAL_GUIDE = window.ZONE_GUIDE;

type RoutePanel = NonNullable<ReturnType<typeof routePanelView>>;

function guideZone(name: string, tier: string, minLevel: number, maxLevel: number, faction: string): GuideZone {
  return { name: name, tier: tier, minLevel: minLevel, maxLevel: maxLevel, faction: faction, note: "" };
}

const SUNFIELD = guideZone("Sunfield", "S", 40, 50, "both");
const ASHVALE = guideZone("Ashvale", "A", 38, 46, "both");
const EMBERPEAK = guideZone("Emberpeak", "B", 39, 47, "both");
const GREYWOOD = guideZone("Greywood", "C", 40, 48, "horde");
const DUNMOOR = guideZone("Dunmoor", "B", 40, 50, "alliance");
const MIRELANDS = guideZone("Mirelands", "D", 40, 50, "both");
const FROSTCLIFF = guideZone("Frostcliff", "A", 50, 58, "both");
const HIGHPEAK = guideZone("Highpeak", "S", 55, 60, "both");

function atLevel(level: number): Snapshot {
  return Object.assign({}, (selectedPlayer() as { snapshot: Snapshot }).snapshot, { level: level });
}

function useTestGuide(): ReturnType<typeof resetPlanner> {
  const setUp = resetPlanner();
  window.ZONE_GUIDE = { tierOrder: ["S", "A", "B", "C", "D"], zones: [SUNFIELD, ASHVALE, EMBERPEAK, GREYWOOD, DUNMOOR, MIRELANDS, FROSTCLIFF, HIGHPEAK] };
  window.FOREVER_MAPS = {
    continents: { Kalimdor: { uiMapId: 1414 } },
    zones: {
      "Sunfield": { continent: "Kalimdor", uiMapId: 1500, rectangle: [0, 0, 1, 1] },
      "Tanaris": { continent: "Kalimdor", uiMapId: 1446, rectangle: [0.25, 0.5, 0.75, 1] }
    }
  };
  return setUp;
}

afterEach(function restoreGuide() {
  window.ZONE_GUIDE = REAL_GUIDE;
});

function leg(zone: string | null, fromLevel: number, toLevel: number, removedZones?: string[]): RouteLeg {
  return { zone: zone, fromLevel: fromLevel, toLevel: toLevel, removedZones: removedZones || [] };
}

function savedLeg(zone: string | null, toLevel: number, removedZones?: string[]): SavedLeg {
  return { zone: zone, toLevel: toLevel, removedZones: removedZones || [] };
}

function panelWithRoute(startLevel: number | null, legs: SavedLeg[]): RoutePanel {
  const { character } = useTestGuide();
  character.route = { startLevel: startLevel, legs: legs };
  const view = routePanelView();
  assert.ok(view !== null);
  return view;
}

function zoneNames(zones: { zone: GuideZone }[]): string[] {
  return zones.map(function nameOf(entry) {
    return entry.zone.name;
  });
}

function place(fields: Partial<Place>): Place {
  return Object.assign({ kind: "npc", name: "Mira Dunwell", title: "", zone: "Tanaris", x: 65, y: 21 }, fields);
}

function questLine(questId: number, fields: { [key: string]: string | number }): string {
  return tocLine("Quest-" + questId + "-S", encodeBase64(fields));
}

function prerequisitesLine(questId: number, prerequisites: number[]): string {
  return tocLine("Quest-" + questId + "-12", encodeBase64(prerequisites));
}

function questDatabase(lines: string[]): QuestieDetails {
  const toc = buildToc(lines);
  return buildQuestieDetails(toc, [], { 17: "The Barrens" }, []);
}

function withCompletedQuests(snapshot: Snapshot, questIds: number[]): Snapshot {
  return Object.assign({}, snapshot, { completedQuestIds: questIds });
}

function stepLinks(steps: { step: { name: string }; url: string; level: string }[]): { name: string; url: string; level: string }[] {
  return steps.map(function linkOf(shown) {
    return { name: shown.step.name, url: shown.url, level: shown.level };
  });
}

function slotRow(slotKey: string): SlotUpgradeRow {
  return { slotDefinition: slotOf(slotKey), best: null, quicker: null, onTheWay: null, offPath: [], priority: 1 };
}

test("a quest, vendor or drop source links its name to Wowhead with its details around it", function linksSourceNames() {
  useTestGuide();
  assert.deepEqual(sourceLineView({ type: "quest", questId: 7, quest: "Bandit Trouble", level: 20, zone: "The Barrens" }).linked, { prefix: "Quest: ", url: WOWHEAD + "quest=7", name: "Bandit Trouble", suffix: " (level 20, The Barrens)" });
  assert.deepEqual(sourceLineView({ type: "quest", questId: 8, quest: "Ogre Den", elite: true, questLevel: 45, zone: "Tanaris" }).linked, { prefix: "Elite quest: ", url: WOWHEAD + "quest=8", name: "Ogre Den", suffix: " (level 45, bring a group, Tanaris)" });
  assert.deepEqual(sourceLineView({ type: "vendor", npcId: 55, npc: "Torvan Ashgrip", title: "Armorer", zone: "The Barrens" }).linked, { prefix: "Vendor: ", url: WOWHEAD + "npc=55", name: "Torvan Ashgrip", suffix: ", Armorer (The Barrens)" });
  assert.deepEqual(sourceLineView({ type: "vendor", npcId: 56, npc: "Wandering Trader" }).linked, { prefix: "Vendor: ", url: WOWHEAD + "npc=56", name: "Wandering Trader", suffix: "" });
  const drop = sourceLineView({ type: "drop", npcId: 77, npc: "Sandscale Raider", minLevel: 44, maxLevel: 45, rank: 1, zone: "Tanaris" });
  assert.deepEqual(drop.linked, { prefix: "Drops from ", url: WOWHEAD + "npc=77", name: "Sandscale Raider", suffix: " (level 44-45, elite, Tanaris)" });
  assert.equal(drop.icon, "drop");
  assert.equal(drop.plainText, "");
  assert.equal(sourceLineView({ type: "drop", npcId: 3975, npc: "Herod", rank: 3, zone: "Scarlet Monastery", dungeon: "Scarlet Armory" }).linked?.suffix, " (boss, Scarlet Armory)", "a drop in a split instance names its part");
  assert.equal(sourceLineView({ type: "quest", questId: 1053, quest: "In the Name of the Light", level: 40, zone: "Scarlet Monastery", dungeon: "Scarlet Cathedral" }).linked?.suffix, " (level 40, Scarlet Cathedral)");
  assert.deepEqual(sourceLineView({ type: "drop", npcId: 260152, npc: "", rank: 1, zone: "The Barrow Deeps" }).linked, { prefix: "Drops in ", url: WOWHEAD + "npc=260152", name: "The Barrow Deeps", suffix: " (elite)" }, "a creature without a name shows only where it is");
  assert.equal(sourceLineView({ type: "drop", npcId: 1, npc: "" }).linked?.name, "an unknown place");
  const craft = sourceLineView({ type: "craft", profession: "Tailoring" });
  assert.equal(craft.linked, null);
  assert.equal(craft.icon, "craft");
  assert.equal(craft.plainText, "Crafted: Tailoring");
});

test("a source line with a map is marked and focusable, and one without a map is neither", function marksSourceLinesWithMaps() {
  useTestGuide();
  const vendor: ItemSource = { type: "vendor", npcId: 55, npc: "Torvan Ashgrip", zone: "Tanaris", x: 45, y: 58 };
  const mapped = sourceLineView(vendor);
  assert.deepEqual(mapped.mapAttributes, { "data-map-zone": "Tanaris", "data-map-x": "45", "data-map-y": "58", "data-map-caption": "Torvan Ashgrip, Tanaris (45.0, 58.0)" });
  assert.equal(mapped.classes, "has-map");
  assert.equal(mapped.tabIndex, 0);
  const craft = sourceLineView({ type: "craft", profession: "Tailoring" });
  assert.deepEqual(craft.mapAttributes, {});
  assert.equal(craft.classes, undefined);
  assert.equal(craft.tabIndex, undefined);
});

test("a quest giver reads who, their title and zone, an item start reads what starts it, and an unknown giver says so", function describesQuestGivers() {
  useTestGuide();
  assert.equal(questPlaceView(place({ title: "Fight Promoter" })).description, "From Mira Dunwell, Fight Promoter in Tanaris");
  assert.equal(questPlaceView(place({ zone: "" })).description, "From Mira Dunwell");
  assert.equal(questPlaceView(place({ kind: "item", name: "Torn Letter", title: "Ignored", zone: "" })).description, "Starts from Torn Letter");
  assert.equal(questPlaceView(null).description, "Quest giver unknown");
});

test("a quest giver in a mapped zone gets a hover map, and one with coordinates a waypoint", function mapsQuestGivers() {
  useTestGuide();
  const giver = questPlaceView(place({}));
  assert.deepEqual(giver.mapAttributes, { "data-map-zone": "Tanaris", "data-map-x": "65", "data-map-y": "21", "data-map-caption": "Tanaris (65.0, 21.0)" });
  assert.equal(giver.classes, "quest-step-place has-map");
  assert.equal(giver.waypoint, "/way Tanaris 65.0 21.0");
  assert.equal(giver.coordinates, "(65.0, 21.0)");
  assert.equal(giver.waypointTitle, "Copy /way Tanaris 65.0 21.0 for Questie or TomTom");
  const unmapped = questPlaceView(place({ zone: "Duskwood" }));
  assert.deepEqual(unmapped.mapAttributes, {});
  assert.equal(unmapped.classes, "quest-step-place");
  assert.deepEqual(questPlaceView(place({ zone: "" })).mapAttributes, {});
  const unknown = questPlaceView(null);
  assert.deepEqual(unknown.mapAttributes, {});
  assert.equal(unknown.waypoint, "");
  assert.equal(unknown.coordinates, "");
  assert.equal(questPlaceView(place({ x: null, y: null })).coordinates, "");
});

test("a quest chain is read only with Questie connected, without the other faction's steps", function readsChainsForTheCharacter() {
  const { snapshot } = resetPlanner();
  const details = questDatabase([
    questLine(1, { 1: "First Step", 5: 40, 17: 17 }),
    questLine(2, { 1: "Alliance Detour", 5: 40, 6: 77, 17: 17 }),
    questLine(3, { 1: "Final Step", 5: 42, 17: 17 }),
    prerequisitesLine(3, [1, 2])
  ]);
  const connected = questStepsView(details, 3, "Final Step", snapshot);
  assert.equal(connected.progress, "0 of 2 quests in this chain done");
  assert.deepEqual(connected.title, { name: "First Step", url: WOWHEAD + "quest=1", level: " (level 40)" });
  assert.deepEqual(connected.otherSteps, []);
  const withoutQuestie = questStepsView(null, 3, "Final Step", snapshot);
  assert.equal(withoutQuestie.isChainDone, false);
  assert.equal(withoutQuestie.nextStep, null);
  assert.equal(withoutQuestie.progress, "");
  assert.deepEqual(withoutQuestie.title, { name: "Final Step", url: WOWHEAD + "quest=3", level: "" });
  const withoutReader = Object.assign(questieDetails({}), { reader: undefined }) as unknown as QuestieDetails;
  const unread = questStepsView(withoutReader, 3, "Final Step", snapshot);
  assert.equal(unread.nextStep, null);
  assert.equal(unread.progress, "");
});

test("a quest chain leaves out the steps for another class", function leavesOutOtherClassSteps() {
  const { snapshot } = resetPlanner();
  const details = questDatabase([
    questLine(1, { 1: "Mage Errand", 5: 40, 7: 128, 17: 17 }),
    questLine(2, { 1: "Druid Errand", 5: 40, 7: 1024, 17: 17 }),
    questLine(3, { 1: "Final Step", 5: 42, 17: 17 }),
    prerequisitesLine(3, [1, 2])
  ]);
  const view = questStepsView(details, 3, "Final Step", snapshot);
  assert.equal(view.progress, "0 of 2 quests in this chain done");
  assert.equal(view.title.name, "Druid Errand");
});

test("a chain shows its progress, its first open step as the title, one more open step and how many others", function showsChainSteps() {
  const { snapshot } = resetPlanner();
  const details = questDatabase([
    questLine(1, { 1: "Opening", 5: 40, 17: 17 }),
    questLine(2, { 1: "Branch A", 5: 41, 17: 17 }),
    prerequisitesLine(2, [1]),
    questLine(3, { 1: "Branch B", 5: 41, 17: 17 }),
    prerequisitesLine(3, [1]),
    questLine(4, { 1: "Branch C", 5: 42, 17: 17 }),
    prerequisitesLine(4, [1]),
    questLine(5, { 1: "Branch D", 5: 42, 17: 17 }),
    prerequisitesLine(5, [1]),
    questLine(9, { 1: "Reward Quest", 5: 43, 17: 17 }),
    prerequisitesLine(9, [2, 3, 4, 5])
  ]);
  const view = questStepsView(details, 9, "Reward Quest", withCompletedQuests(snapshot, [1]));
  assert.ok(view.nextStep !== null);
  assert.deepEqual(stepLinks([view.nextStep]), [{ name: "Branch A", url: WOWHEAD + "quest=2", level: " (level 41)" }]);
  assert.deepEqual(view.title, { name: "Branch A", url: WOWHEAD + "quest=2", level: " (level 41)" });
  assert.equal(view.progress, "1 of 6 quests in this chain done");
  assert.deepEqual(stepLinks(view.otherSteps), [{ name: "Branch B", url: WOWHEAD + "quest=3", level: " (level 41)" }]);
  assert.equal(view.moreText, "+2 more you can pick up now");
  assert.equal(view.isChainDone, false);
  const twoOpen = questStepsView(details, 9, "Reward Quest", withCompletedQuests(snapshot, [1, 4, 5]));
  assert.deepEqual(stepLinks(twoOpen.otherSteps), [{ name: "Branch B", url: WOWHEAD + "quest=3", level: " (level 41)" }]);
  assert.equal(twoOpen.moreText, "");
});

test("a lone quest or a finished chain keeps the quest's own name and link and shows no progress", function showsLoneQuest() {
  const { snapshot } = resetPlanner();
  const details = questDatabase([questLine(9, { 1: "Reward Quest", 5: 40, 17: 17 })]);
  const lone = questStepsView(details, 9, "Reward Quest", snapshot);
  assert.equal(lone.progress, "");
  assert.deepEqual(lone.title, { name: "Reward Quest", url: WOWHEAD + "quest=9", level: " (level 40)" });
  assert.deepEqual(lone.otherSteps, []);
  assert.equal(lone.moreText, "");
  const finished = questStepsView(details, 9, "Reward Quest", withCompletedQuests(snapshot, [9]));
  assert.equal(finished.nextStep, null);
  assert.deepEqual(finished.title, { name: "Reward Quest", url: WOWHEAD + "quest=9", level: "" });
  assert.equal(finished.isChainDone, true);
  assert.equal(finished.progress, "");
  assert.deepEqual(finished.otherSteps, []);
  assert.equal(finished.moreText, "");
});

test("a chain offers only the steps the character can take, and is never done while its quest isn't", function offersOnlyTakeableSteps() {
  const { snapshot } = resetPlanner();
  const details = questDatabase([
    questLine(1, { 1: "Tailor's Way", 5: 40, 17: 17 }),
    tocLine("Quest-1-18", encodeBase64([197, 230])),
    questLine(2, { 1: "Plain Way", 5: 40, 17: 17 }),
    questLine(9, { 1: "Reward Quest", 5: 42, 17: 17 }),
    tocLine("Quest-9-13", encodeBase64([1, 2]))
  ]);
  const view = questStepsView(details, 9, "Reward Quest", snapshot);
  assert.equal(view.nextStep?.step.name, "Plain Way");
  assert.deepEqual(view.otherSteps, []);
  const stuck = questStepsView(questDatabase([questLine(9, { 1: "Reward Quest", 5: 42, 17: 17 }), tocLine("Quest-9-18", encodeBase64([197, 230]))]), 9, "Reward Quest", snapshot);
  assert.equal(stuck.nextStep, null);
  assert.equal(stuck.isChainDone, false);
});

test("a leg shows its zone's tier, marks the leg you are on or past, and a zone outside the guide reads as tier C without a map", function showsLegState() {
  useTestGuide();
  const sunfield = leg("Sunfield", 42, 46);
  const ahead = routeLegView(sunfield, 0, atLevel(40));
  assert.equal(ahead.tier, "S");
  assert.equal(ahead.classes, "route-leg tier-orange");
  assert.equal(routeLegView(sunfield, 0, atLevel(43)).classes, "route-leg tier-orange route-leg-current");
  assert.equal(routeLegView(sunfield, 0, atLevel(46)).classes, "route-leg tier-orange route-leg-done");
  assert.deepEqual(ahead.mapAttributes, { "data-map-zone": "Sunfield", "data-map-caption": "Sunfield" });
  assert.equal(ahead.zoneClasses, "route-leg-zone has-map");
  assert.equal(ahead.tabIndex, 0);
  const unmapped = routeLegView(leg("Ashvale", 42, 46), 0, atLevel(40));
  assert.equal(unmapped.zoneClasses, "route-leg-zone");
  assert.equal(unmapped.tabIndex, 0);
  const outside = routeLegView(leg("Nowhere", 42, 46), 0, atLevel(40));
  assert.equal(outside.tier, "C");
  assert.deepEqual(outside.mapAttributes, {});
  assert.equal(outside.zoneClasses, "route-leg-zone");
  assert.equal(outside.tabIndex, undefined);
});

test("a leg's level box starts one level above the leg's start and names the zone you leave", function labelsLegEnd() {
  useTestGuide();
  const view = routeLegView(leg("Sunfield", 42, 46), 2, atLevel(40));
  assert.equal(view.lowestEnd, 43);
  assert.equal(view.inputId, "route-end-2");
  assert.equal(view.endLabel, "Leave Sunfield at level");
});

test("a leg warns when it runs past its zone's range or starts below the zone's level", function warnsAboutLegs() {
  useTestGuide();
  assert.deepEqual(routeLegView(leg("Sunfield", 38, 52), 0, atLevel(40)).warnings, [" past the zone's range, quests turn green", " · starts before the zone's level 40, quests will be harder"]);
  assert.deepEqual(routeLegView(leg("Sunfield", 39, 51), 0, atLevel(40)).warnings, []);
  assert.deepEqual(routeLegView(leg("Nowhere", 38, 52), 0, atLevel(40)).warnings, []);
});

test("the route panel follows the selected character and its path, and is empty without a snapshot", function followsSelectedCharacter() {
  const { character, snapshot, state } = useTestGuide();
  chooseZone(character, snapshot, "Sunfield");
  const view = routePanelView();
  assert.ok(view !== null);
  assert.equal(view.snapshot.level, snapshot.level);
  assert.deepEqual(view.legs, [leg("Sunfield", 43, 50)]);
  assert.equal(view.question, "From level 50, where next?");
  const other: Character = { slug: "other-hero", displayName: "Other Hero", hiddenItemIds: [] };
  const otherSnapshot = Object.assign({}, snapshot, { level: 30 });
  state.settings.characters.push(other);
  state.snapshots[other.slug] = otherSnapshot;
  state.settings.selectedCharacterSlug = other.slug;
  const otherView = routePanelView();
  assert.ok(otherView !== null);
  assert.equal(otherView.snapshot.level, 30);
  assert.deepEqual(otherView.legs, []);
  state.settings.selectedCharacterSlug = character.slug;
  Reflect.deleteProperty(state.snapshots, character.slug);
  assert.equal(routePanelView(), null);
  const choices = zoneChoicesView(null, false);
  assert.deepEqual(choices.ready, []);
  assert.deepEqual(choices.later, []);
  assert.equal(choices.showsToggle, false);
});

test("each leg row knows the zone after it and whether its levels are empty", function buildsLegRows() {
  const view = panelWithRoute(42, [savedLeg("Sunfield", 46), savedLeg(null, 50, ["Ashvale"]), savedLeg("Frostcliff", 58)]);
  const legs = [leg("Sunfield", 42, 46), leg(null, 46, 50, ["Ashvale"]), leg("Frostcliff", 50, 58)];
  assert.deepEqual(view.legs, legs);
  assert.deepEqual(view.rows, [
    { key: "0-Sunfield", leg: legs[0], index: 0, isEmpty: false, nextZone: "" },
    { key: "1-null", leg: legs[1], index: 1, isEmpty: true, nextZone: "Frostcliff" },
    { key: "2-Frostcliff", leg: legs[2], index: 2, isEmpty: false, nextZone: "" }
  ]);
});

test("a path is open below level 60, has empty levels while a removed zone leaves a hole, and is done otherwise", function tellsPathStatus() {
  const open = panelWithRoute(42, [savedLeg("Sunfield", 46)]);
  assert.equal(open.hasEmptyLevels, false);
  assert.equal(open.isDone, false);
  const withHole = panelWithRoute(42, [savedLeg("Sunfield", 50), savedLeg(null, 55, ["Frostcliff"]), savedLeg("Highpeak", 60)]);
  assert.equal(withHole.hasEmptyLevels, true);
  assert.equal(withHole.isDone, false);
  const done = panelWithRoute(42, [savedLeg("Sunfield", 55), savedLeg("Highpeak", 60)]);
  assert.equal(done.hasEmptyLevels, false);
  assert.equal(done.isDone, true);
});

test("the panel asks where you level now, then where next from the path's end", function asksWhereNext() {
  assert.equal(panelWithRoute(null, []).question, "Where are you leveling now?");
  assert.equal(panelWithRoute(42, [savedLeg("Sunfield", 46)]).question, "From level 46, where next?");
});

test("zone suggestions start at the path's end for the character's faction and leave out the zone you are in", function suggestsFromPathEnd() {
  const view = panelWithRoute(42, [savedLeg("Sunfield", 46)]);
  assert.deepEqual(view.suggestions.ready.map(function nameOf(zone) {
    return zone.name;
  }), ["Emberpeak", "Greywood", "Mirelands"]);
  assert.deepEqual(view.suggestions.later, [FROSTCLIFF]);
});

test("the panel suggests zones only while it asks where next, not with a gap to close or a finished path", function suggestsOnlyWhenAsking() {
  const { character } = useTestGuide();
  character.route = { startLevel: 42, legs: [savedLeg("Sunfield", 46)] };
  const gap: PendingGap = { zone: "Frostcliff", fromLevel: 46, startLevel: 50 };
  routeEditor.pendingGap = gap;
  const closingGap = routePanelView();
  assert.ok(closingGap !== null);
  assert.deepEqual(closingGap.pendingGap, gap);
  assert.deepEqual(closingGap.suggestions, { ready: [], later: [], areDungeons: false });
  character.route.legs[0].toLevel = 47;
  const movedEnd = routePanelView();
  assert.ok(movedEnd !== null);
  assert.equal(movedEnd.pendingGap, null);
  assert.equal(movedEnd.suggestions.ready.length > 0, true);
  routeEditor.pendingGap = null;
  const done = panelWithRoute(42, [savedLeg("Sunfield", 55), savedLeg("Highpeak", 60)]);
  assert.equal(done.pendingGap, null);
  assert.deepEqual(done.suggestions, { ready: [], later: [], areDungeons: false });
});

test("ready zones are labelled with their level range and later zones with the level they start at", function labelsZoneChoices() {
  const choices = zoneChoicesView(panelWithRoute(42, [savedLeg("Sunfield", 46)]), true);
  assert.deepEqual(choices.ready, [{ zone: EMBERPEAK, label: "39–47", upgrades: 0 }, { zone: GREYWOOD, label: "40–48", upgrades: 0 }, { zone: MIRELANDS, label: "40–50", upgrades: 0 }]);
  assert.deepEqual(choices.later, [{ zone: FROSTCLIFF, label: "starts at 50", upgrades: 0 }]);
});

test("the zone toggle counts the hidden zones, offers fewer once all show, and hides when nothing is hidden", function togglesZones() {
  const leveling = panelWithRoute(null, []);
  const fewer = zoneChoicesView(leveling, false);
  assert.deepEqual(zoneNames(fewer.ready), ["Sunfield", "Ashvale", "Emberpeak"]);
  assert.equal(fewer.toggleText, "Show all zones (2 more)");
  assert.equal(fewer.showsToggle, true);
  const all = zoneChoicesView(leveling, true);
  assert.equal(all.ready.length, 5);
  assert.equal(all.toggleText, "Show fewer zones");
  assert.equal(all.showsToggle, true);
  const lastZones = zoneChoicesView(panelWithRoute(50, [savedLeg("Frostcliff", 54)]), false);
  assert.deepEqual(zoneNames(lastZones.ready), ["Highpeak"]);
  assert.equal(lastZones.showsToggle, false);
});

test("a zone choice carries its tier colour and is marked when it has a map", function colorsZoneChoices() {
  useTestGuide();
  const sunfield = zoneChoiceView(SUNFIELD, 0);
  assert.equal(sunfield.classes, "zone-choice tier-orange has-map");
  assert.equal(sunfield.mapAttributes["data-map-zone"], "Sunfield");
  assert.deepEqual(zoneChoiceView(GREYWOOD, 2), { mapAttributes: { title: "Greywood" }, classes: "zone-choice tier-grey", upgradesText: "2↑", upgradesLabel: "2 slots with an upgrade here" });
});

test("empty levels name the removed zones and offer up to three other zones that fit them", function fillsEmptyLevels() {
  useTestGuide();
  const view = emptyLevelsView(leg(null, 42, 46, ["Ashvale", "Dunmoor"]), "Frostcliff", "HORDE", false);
  assert.equal(view.question, "Levels 42–46 are empty (you removed Ashvale and Dunmoor). Where do you want to level instead?");
  assert.deepEqual(view.fillers, [
    { zone: SUNFIELD, classes: "route-gap-option tier-orange", text: " Sunfield from 42 to 46" },
    { zone: EMBERPEAK, classes: "route-gap-option tier-green", text: " Emberpeak from 42 to 46" },
    { zone: GREYWOOD, classes: "route-gap-option tier-grey", text: " Greywood from 42 to 46" }
  ]);
});

test("a race's own starting zone is the first to fill a gap or empty levels with", function fillsWithOwnStartingZone() {
  useTestGuide();
  window.ZONE_GUIDE = { tierOrder: ["S", "A", "B", "C", "D"], zones: [SUNFIELD, EMBERPEAK, Object.assign({}, GREYWOOD, { races: [96] })] };
  const gap: PendingGap = { zone: "Frostcliff", fromLevel: 46, startLevel: 50 };
  assert.deepEqual(zoneNames(gapResolverView(gap, [], "HORDE", false, 96).fillers), ["Greywood", "Sunfield", "Emberpeak"]);
  assert.deepEqual(zoneNames(gapResolverView(gap, [], "HORDE", false, 2).fillers), ["Sunfield", "Emberpeak", "Greywood"]);
  assert.deepEqual(zoneNames(emptyLevelsView(leg(null, 42, 46), "Frostcliff", "HORDE", false, 96).fillers), ["Greywood", "Sunfield", "Emberpeak"]);
});

test("starting the next zone earlier warns only when it starts above the empty levels", function startsNextZoneEarlier() {
  useTestGuide();
  assert.equal(emptyLevelsView(leg(null, 46, 50), "Frostcliff", "HORDE", false).startEarlyText, "Start Frostcliff at 46 (quests will be harder)");
  assert.equal(emptyLevelsView(leg(null, 49, 50), "Frostcliff", "HORDE", false).startEarlyText, "Start Frostcliff at 49");
});

test("a level gap offers to stay in the last zone, fill it in one of three other zones, or start early", function closesGaps() {
  useTestGuide();
  const gap: PendingGap = { zone: "Frostcliff", fromLevel: 46, startLevel: 50 };
  const view = gapResolverView(gap, [leg("Sunfield", 42, 46)], "HORDE", false);
  assert.equal(view.question, "Frostcliff starts at level 50, but your path reaches 46. How do you want to close the gap?");
  assert.equal(view.stayText, "Stay in Sunfield until 50");
  assert.equal(gapResolverView(gap, [], "HORDE", false).stayText, "");
  assert.deepEqual(zoneNames(view.fillers), ["Emberpeak", "Greywood", "Mirelands"]);
  assert.deepEqual(view.fillers[0], { zone: EMBERPEAK, classes: "route-gap-option tier-green", text: " Fill 46–50 in Emberpeak" });
  assert.deepEqual(zoneNames(gapResolverView(gap, [], "HORDE", false).fillers), ["Sunfield", "Emberpeak", "Greywood"]);
  assert.equal(view.earlyText, "Start Frostcliff early at 46 (quests will be harder)");
});

test("a paired slot lists each part with what it replaces or a line to fill the empty slot", function showsPairedSlots() {
  const { snapshot } = resetPlanner();
  const ring = sampleItem({ id: 11, name: "Band", slot: "FINGER" });
  snapshot.equipment = { FINGER_1: ring };
  const parts = [slotRow("FINGER_1"), slotRow("FINGER_2")];
  const paired: PairedUpgradeRow = { group: true, slotDefinition: slotOf("FINGER_1"), parts: parts, priority: 1 };
  assert.deepEqual(priorityEntryView(paired, snapshot), {
    group: {
      label: "Rings",
      parts: [
        { slotDefinition: slotOf("FINGER_1"), anchor: "upgrade-FINGER_1", equipped: ring, emptyText: "Fill your empty ring slot", options: [] },
        { slotDefinition: slotOf("FINGER_2"), anchor: "upgrade-FINGER_2", equipped: null, emptyText: "Fill your empty ring slot", options: [] }
      ]
    },
    single: null
  });
});

test("a single slot shows what you wear in it and is no group", function showsSingleSlots() {
  const { snapshot } = resetPlanner();
  const helm = sampleItem({ id: 12, name: "Helm" });
  snapshot.equipment = { HEAD: helm };
  const head = slotRow("HEAD");
  assert.deepEqual(priorityEntryView(head, snapshot), { group: null, single: { slotDefinition: slotOf("HEAD"), anchor: "upgrade-HEAD", equipped: helm, emptyText: "Fill your empty head slot", options: [] } });
});

test("a slot lists its best, quicker and on-the-way picks, then the picks off your path", function listsSlotOptions() {
  const { snapshot } = resetPlanner();
  const best = candidateOf(sampleItem({ id: 21, name: "Best Helm" }));
  const quicker = candidateOf(sampleItem({ id: 22, name: "Quick Helm" }));
  const onTheWay = candidateOf(sampleItem({ id: 23, name: "Path Helm" }));
  const offPath = [candidateOf(sampleItem({ id: 24, name: "Far Helm" })), candidateOf(sampleItem({ id: 25, name: "Lost Helm" }))];
  const head: SlotUpgradeRow = { slotDefinition: slotOf("HEAD"), best: best, quicker: quicker, onTheWay: onTheWay, offPath: offPath, priority: 1 };
  const single = priorityEntryView(head, snapshot).single;
  assert.ok(single !== null);
  assert.deepEqual(single.options.map(function brief(option) { return [option.key, option.kind, option.candidate.item.name]; }), [
    ["best", "best", "Best Helm"],
    ["quicker", "quicker", "Quick Helm"],
    ["onTheWay", "onTheWay", "Path Helm"],
    ["offPath-24", "offPath", "Far Helm"],
    ["offPath-25", "offPath", "Lost Helm"]
  ]);
  const offPathOnly = priorityEntryView({ slotDefinition: slotOf("HEAD"), best: null, quicker: null, onTheWay: null, offPath: offPath.slice(0, 1), priority: 1 }, snapshot).single;
  assert.deepEqual(offPathOnly?.options.map(function kindOf(option) { return option.kind; }), ["offPath"]);
});

test("the undo notice shows what was last hidden for the selected character, and nothing otherwise", function showsUndoText() {
  const { character } = resetPlanner();
  lastHidden.value = null;
  assert.equal(undoNoticeView(), null);
  lastHidden.value = { slug: character.slug, kind: "item", itemId: 11, dungeonName: "", text: "Hid Band." };
  assert.equal(undoNoticeView(), "Hid Band.");
  lastHidden.value = { slug: "someone-else", kind: "item", itemId: 11, dungeonName: "", text: "Hid Band." };
  assert.equal(undoNoticeView(), null);
  lastHidden.value = null;
});

test("with dungeons as the way to level, the path asks which dungeon and offers dungeons", function asksForDungeons() {
  const { character, snapshot } = useTestGuide();
  character.playstyle = "dungeons";
  snapshot.level = 20;
  window.FOREVER_DUNGEONS = [
    { name: "Wailing Caverns", minLevel: 17, areas: ["Wailing Caverns"], questIds: [] },
    { name: "Shadowfang Keep", minLevel: 18, areas: ["Shadowfang Keep"], questIds: [] },
    { name: "Blackfathom Deeps", minLevel: 22, areas: ["Blackfathom Deeps"], questIds: [] },
    { name: "Razorfen Kraul", minLevel: 24, areas: ["Razorfen Kraul"], questIds: [] }
  ];
  const view = routePanelView();
  assert.ok(view !== null);
  assert.equal(view.question, "Which dungeon now?");
  const choices = zoneChoicesView(view, false);
  assert.deepEqual(zoneNames(choices.ready), ["Shadowfang Keep", "Wailing Caverns"]);
  assert.deepEqual(zoneNames(choices.later), ["Blackfathom Deeps"]);
  assert.equal(choices.toggleText, "Show all dungeons (1 more)");
  character.route = { startLevel: 20, legs: [{ zone: "Shadowfang Keep", toLevel: 23 }] };
  assert.equal(routePanelView()?.question, "From level 23, which dungeon next?");
});

test("with dungeons as the way to level, a character below the first dungeon is asked for a zone", function asksForZoneBeforeDungeons() {
  const { character, snapshot } = useTestGuide();
  character.playstyle = "dungeons";
  window.FOREVER_DUNGEONS = [{ name: "Wailing Caverns", minLevel: 44, areas: ["Wailing Caverns"], questIds: [] }];
  const view = routePanelView();
  assert.equal(view?.question, "Where are you leveling now?");
  const choices = zoneChoicesView(view, false);
  assert.deepEqual(zoneNames(choices.ready), ["Sunfield", "Ashvale", "Emberpeak"]);
  assert.equal(choices.toggleText, "Show all zones (2 more)");
  snapshot.level = 44;
  assert.equal(routePanelView()?.question, "Which dungeon now?");
});

test("a dungeon leg shows its side's tier, warns past its range or before it opens, and lists no quests without Questie", function showsDungeonLeg() {
  useTestGuide();
  window.FOREVER_DUNGEONS = [{ name: "Shadowfang Keep", minLevel: 18, areas: ["Shadowfang Keep"], questIds: [1005] }];
  window.ZONE_GUIDE = Object.assign({}, window.ZONE_GUIDE, { dungeonGuide: { "Shadowfang Keep": { endLevel: 23, tier: "S", allianceTier: "D" } } });
  const keep: RouteLeg = { zone: "Shadowfang Keep", fromLevel: 20, toLevel: 23 };
  const view = routeLegView(keep, 0, atLevel(20));
  assert.equal(view.tier, "S");
  assert.equal(view.classes, "route-leg tier-orange route-leg-current");
  assert.equal(routeLegView(keep, 0, Object.assign(atLevel(20), { factionType: "ALLIANCE" })).tier, "D");
  assert.deepEqual(view.warnings, []);
  assert.equal(view.questsText, "");
  assert.deepEqual(routeLegView({ zone: "Shadowfang Keep", fromLevel: 16, toLevel: 26 }, 0, atLevel(16)).warnings, [" past the dungeon's range, it gives little", " · it opens at level 18"]);
});

test("in Dungeons mode, empty levels and gaps are filled with dungeons", function fillsWithDungeons() {
  useTestGuide();
  window.FOREVER_DUNGEONS = [
    { name: "Wailing Caverns", minLevel: 17, areas: ["Wailing Caverns"], questIds: [] },
    { name: "Shadowfang Keep", minLevel: 18, areas: ["Shadowfang Keep"], questIds: [] }
  ];
  assert.deepEqual(zoneNames(emptyLevelsView(leg(null, 18, 21, ["Ashvale"]), "Blackfathom Deeps", "HORDE", true).fillers), ["Shadowfang Keep", "Wailing Caverns"]);
  const gap: PendingGap = { zone: "Blackfathom Deeps", fromLevel: 18, startLevel: 22 };
  assert.deepEqual(zoneNames(gapResolverView(gap, [], "HORDE", true).fillers), ["Shadowfang Keep", "Wailing Caverns"]);
});

test("a chain counts either-or steps as one, done once any of them is, and leaves out a step closed by its exclusive partner", function countsChainProgressByWaysIn() {
  const { snapshot } = resetPlanner();
  const details = questDatabase([
    questLine(2, { 1: "Way One", 5: 40, 17: 17 }),
    questLine(3, { 1: "Way Two", 5: 40, 17: 17 }),
    questLine(4, { 1: "Way Three", 5: 40, 17: 17 }),
    questLine(9, { 1: "Ways In End", 5: 42, 17: 17 }),
    tocLine("Quest-9-13", encodeBase64([2, 3, 4])),
    questLine(6, { 1: "Closed Detour", 5: 40, 17: 17 }),
    tocLine("Quest-6-16", encodeBase64([7])),
    questLine(8, { 1: "Open Step", 5: 40, 17: 17 }),
    questLine(10, { 1: "Group End", 5: 42, 17: 17 }),
    prerequisitesLine(10, [6, 8])
  ]);
  assert.equal(questStepsView(details, 9, "Ways In End", snapshot).progress, "0 of 2 quests in this chain done");
  assert.equal(questStepsView(details, 9, "Ways In End", withCompletedQuests(snapshot, [3])).progress, "1 of 2 quests in this chain done");
  assert.equal(questStepsView(details, 10, "Group End", snapshot).progress, "0 of 3 quests in this chain done");
  assert.equal(questStepsView(details, 10, "Group End", withCompletedQuests(snapshot, [7])).progress, "0 of 2 quests in this chain done");
});
