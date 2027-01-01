import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { candidateOf, listed, questieDetails, sampleItem, slotOf, tsmPrices } from "./helpers/fixtures.ts";
import type { CraftSource, Item, Swing } from "../web/src/types.ts";
import { comparisonTooltip, creatureLevelText, creatureRankText, describeSource, effectNote, gainView, itemTooltip, joinDetails, missingReputationText, offPathText, optionSubtitle, questLevelText, questPrefix, routeBadge, rowPrices, slotGainBadge, sourcePlace } from "../web/src/ui/upgrade-card.ts";
import { withEnchant } from "../web/src/enchants.ts";
import { statLabel } from "../web/src/ui/tooltip.ts";
import type { TooltipLine } from "../web/src/ui/tooltip.ts";

const NO_SWING: Swing = { seconds: 0, averageHit: 0 };

function lineTexts(lines: TooltipLine[]): string[][] {
  return lines.map(function classAndText(line) {
    return [line.className, line.text];
  });
}

function oldMace(): Item {
  return sampleItem({ id: 11, name: "Old Mace", slot: "WEAPONMAINHAND", itemClass: "Weapon", itemSubclass: "Mace", weapon: { minimumDamage: 80, maximumDamage: 120, speed: 2.5, damagePerSecond: 30 }, stats: { STRENGTH: 4 } });
}

function greatStaff(): Item {
  return sampleItem({ id: 13, name: "Great Staff", quality: "EPIC", slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Staff", weapon: { damagePerSecond: 42.5 }, stats: { STRENGTH: 10, AGILITY: 6 } });
}

test("a source's details join with commas in brackets, leaving out the empty ones", function joinsDetails() {
  assert.equal(joinDetails(["level 44", undefined, "", "boss", "Zul'Farrak"]), " (level 44, boss, Zul'Farrak)");
  assert.equal(joinDetails([undefined, ""]), "");
});

test("a creature's level reads as a range, a single level, or nothing when unknown", function creatureLevels() {
  assert.equal(creatureLevelText({ type: "drop", minLevel: 44, maxLevel: 46 }), "level 44-46");
  assert.equal(creatureLevelText({ type: "drop", minLevel: 48, maxLevel: 48 }), "level 48");
  assert.equal(creatureLevelText({ type: "drop", minLevel: 30 }), "level 30");
  assert.equal(creatureLevelText({ type: "drop", maxLevel: 30 }), "");
});

test("a creature's rank is named, and a normal creature has none", function creatureRanks() {
  assert.deepEqual([1, 2, 3, 4].map(creatureRankText), ["elite", "rare elite", "boss", "rare"]);
  assert.equal(creatureRankText(0), "");
  assert.equal(creatureRankText(undefined), "");
});

test("an elite quest asks you to bring a group, with its level when known", function eliteQuests() {
  assert.equal(questPrefix({ type: "quest", elite: true }), "Elite quest: ");
  assert.equal(questPrefix({ type: "quest" }), "Quest: ");
  assert.equal(questLevelText({ type: "quest", elite: true, questLevel: 52, level: 50 }), "level 52, bring a group");
  assert.equal(questLevelText({ type: "quest", elite: true }), "bring a group");
  assert.equal(questLevelText({ type: "quest", level: 30 }), "level 30");
  assert.equal(questLevelText({ type: "quest", level: 28, questLevel: 38 }), "level 38", "a dungeon quest shows its own level, though it counts from its required level");
  assert.equal(questLevelText({ type: "quest" }), "");
});

test("sources without a link are described in words", function describesSources() {
  assert.equal(describeSource({ type: "more-drops", count: 3 }), "…and 3 more creatures");
  assert.equal(describeSource({ type: "more-drops", count: 1 }), "…and 1 more creature");
  assert.equal(describeSource({ type: "world-drop", count: 144 }), "World drop (144 creatures can drop it)");
  assert.equal(describeSource({ type: "object", name: "Solid Chest", zone: "Stranglethorn Vale" }), "Found in Solid Chest (Stranglethorn Vale)");
  assert.equal(describeSource({ type: "object", name: "Solid Chest" }), "Found in Solid Chest");
  assert.equal(describeSource({ type: "craft", profession: "Leatherworking" }), "Crafted: Leatherworking");
  assert.equal(describeSource({ type: "owned", place: "bank" }), "You have it, in your bank");
  assert.equal(describeSource({ type: "vendor", npc: "Torvan Ashgrip" }), "Unknown source");
});

test("a stat without a label of its own is spelled out from its key", function statLabels() {
  assert.equal(statLabel("AGILITY"), "Agility");
  assert.equal(statLabel("BONUS_STAT_ARCANE_DAMAGE_DONE"), "Arcane damage");
  assert.equal(statLabel("BONUS_STAT_ATTACK_POWER_VS_BEAST"), "Attack power vs beast");
});

test("the comparison tooltip shows each stat of the upgrade with its difference to what you wear, and what you'd lose", function comparesStats() {
  const { character, snapshot } = resetPlanner();
  snapshot.equipment.HEAD = sampleItem({ id: 1, name: "Old Cap", stats: { AGILITY: 10, STAMINA: 5, SPIRIT: 3 } });
  const mask = sampleItem({ id: 2, name: "Bandit Mask", quality: "RARE", stats: { AGILITY: 8, STAMINA: 5, STRENGTH: 3 } });
  assert.deepEqual(comparisonTooltip(slotOf("HEAD"), snapshot, character, candidateOf(mask, { gain: 5 })), {
    title: "Bandit Mask",
    titleClass: "quality-rare",
    subtitle: "Head · Leather",
    lines: [
      { className: "tooltip-worse", text: "+8 Agility (-2)" },
      { className: "", text: "+5 Stamina" },
      { className: "tooltip-better", text: "+3 Strength (+3)" },
      { className: "tooltip-worse", text: "−3 Spirit (lost)" }
    ]
  });
});

test("compared with an empty slot, every stat of the upgrade is a gain", function comparesWithEmptySlot() {
  const { character, snapshot } = resetPlanner();
  const mask = sampleItem({ id: 2, name: "Bandit Mask", stats: { AGILITY: 14 } });
  assert.deepEqual(lineTexts(comparisonTooltip(slotOf("HEAD"), snapshot, character, candidateOf(mask)).lines), [["tooltip-better", "+14 Agility (+14)"]]);
});

test("a ring is compared with the ring in its own slot only", function comparesOwnRingSlot() {
  const { character, snapshot } = resetPlanner();
  snapshot.equipment.FINGER_1 = sampleItem({ id: 3, name: "Agile Band", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 10 } });
  snapshot.equipment.FINGER_2 = sampleItem({ id: 4, name: "Sturdy Band", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { STAMINA: 4 } });
  const ring = sampleItem({ id: 5, name: "New Band", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 6 } });
  const firstRing = comparisonTooltip(slotOf("FINGER_1"), snapshot, character, candidateOf(ring));
  assert.equal(firstRing.subtitle, "Ring");
  assert.deepEqual(lineTexts(firstRing.lines), [["tooltip-worse", "+6 Agility (-4)"]]);
  assert.deepEqual(lineTexts(comparisonTooltip(slotOf("FINGER_2"), snapshot, character, candidateOf(ring)).lines), [["tooltip-better", "+6 Agility (+6)"], ["tooltip-worse", "−4 Stamina (lost)"]]);
});

test("a two-handed upgrade is compared with your main hand and off hand together", function comparesTwoHanderWithBothHands() {
  const { character, snapshot } = resetPlanner();
  snapshot.equipment.MAIN_HAND = oldMace();
  snapshot.equipment.OFF_HAND = sampleItem({ id: 12, name: "Glowing Orb", slot: "HOLDABLE", itemSubclass: "Miscellaneous", stats: { INTELLECT: 5 } });
  assert.deepEqual(comparisonTooltip(slotOf("MAIN_HAND"), snapshot, character, candidateOf(greatStaff(), { gain: 50 })), {
    title: "Great Staff",
    titleClass: "quality-epic",
    subtitle: "Main hand · Staff",
    lines: [
      { className: "tooltip-better", text: "42.5 damage per second (+12.5)" },
      { className: "tooltip-better", text: "+10 Strength (+6)" },
      { className: "tooltip-better", text: "+6 Agility (+6)" },
      { className: "tooltip-worse", text: "−5 Intellect (lost)" }
    ]
  });
});

test("a one-handed upgrade is compared with your main hand alone, and a slower weapon shows what it loses", function comparesOneHander() {
  const { character, snapshot } = resetPlanner();
  snapshot.equipment.MAIN_HAND = oldMace();
  snapshot.equipment.OFF_HAND = sampleItem({ id: 12, name: "Glowing Orb", slot: "HOLDABLE", itemSubclass: "Miscellaneous", stats: { INTELLECT: 5 } });
  const club = sampleItem({ id: 14, name: "Spiked Club", slot: "WEAPONMAINHAND", itemClass: "Weapon", itemSubclass: "Mace", weapon: { damagePerSecond: 28 }, stats: { STRENGTH: 4 } });
  assert.deepEqual(lineTexts(comparisonTooltip(slotOf("MAIN_HAND"), snapshot, character, candidateOf(club)).lines), [["tooltip-worse", "28.0 damage per second (-2)"], ["", "+4 Strength"]]);
  snapshot.equipment = {};
  assert.deepEqual(lineTexts(comparisonTooltip(slotOf("MAIN_HAND"), snapshot, character, candidateOf(club)).lines)[0], ["tooltip-better", "28.0 damage per second (+28)"]);
});

test("weapon damage a spec doesn't use is greyed out and says so", function unusedWeaponDamage() {
  const { character, snapshot } = resetPlanner();
  snapshot.talentSpecs = ["druid-balance"];
  snapshot.equipment.MAIN_HAND = oldMace();
  const line = comparisonTooltip(slotOf("MAIN_HAND"), snapshot, character, candidateOf(greatStaff())).lines[0];
  assert.deepEqual(line, { className: "tooltip-irrelevant", text: "42.5 damage per second (+12.5), not used by your spec" });
});

test("the comparison tooltip names the level an upgrade above yours needs, and says when that level is a guess", function comparisonLevel() {
  const { character, snapshot } = resetPlanner();
  const helm = sampleItem({ id: 6, name: "Tall Helm", requiredLevel: 46, usableLevel: 46 });
  assert.equal(comparisonTooltip(slotOf("HEAD"), snapshot, character, candidateOf(helm)).subtitle, "Head · Leather · level 46");
  helm.levelEstimated = true;
  assert.equal(comparisonTooltip(slotOf("HEAD"), snapshot, character, candidateOf(helm)).subtitle, "Head · Leather · about level 46");
  helm.usableLevel = 43;
  helm.itemSubclass = "";
  assert.equal(comparisonTooltip(slotOf("HEAD"), snapshot, character, candidateOf(helm)).subtitle, "Head");
});

test("an armor proc in the comparison tooltip goes off on the main hand you wear", function comparisonEffectUsesMainHand() {
  const gloves = sampleItem({ id: 181, name: "Proc Gloves", slot: "HAND", effects: ["Chance on hit: Smite", "Equip: Something odd."] });
  const { character, snapshot } = resetPlanner([gloves]);
  window.FOREVER_ITEM_EFFECTS = { 181: { "Chance on hit: Smite": { perHit: 0.15, icdSeconds: 20, damage: 50 } } };
  assert.deepEqual(lineTexts(comparisonTooltip(slotOf("HANDS"), snapshot, character, candidateOf(gloves)).lines), [
    ["tooltip-effect", "Chance on hit: Smite — not counted"],
    ["tooltip-effect", "Equip: Something odd. — not counted"]
  ]);
  snapshot.equipment.MAIN_HAND = oldMace();
  assert.deepEqual(lineTexts(comparisonTooltip(slotOf("HANDS"), snapshot, character, candidateOf(gloves)).lines)[0], ["tooltip-effect", "Chance on hit: Smite — counted as +1.4 damage per second (50 damage, about 1.6 times a minute)"]);
  window.FOREVER_ITEM_EFFECTS = {};
});

test("the tooltip of a worn item lists its damage, stats, effects and enchant", function wornItemTooltip() {
  const mace = sampleItem({ id: 20, name: "Runed Mace", quality: "RARE", slot: "WEAPONMAINHAND", itemClass: "Weapon", itemSubclass: "Mace", weapon: { damagePerSecond: 31.4 }, stats: { STRENGTH: 7, HIT_RATING: 10 }, effects: ["Equip: Improves your chance to hit by 1%."] });
  resetPlanner([mace]);
  window.FOREVER_ENCHANTS = { effects: { 5: { text: "Strength +4", stats: { STRENGTH: 4 } }, 6: { text: "Fishing +5" } }, recipes: {}, items: {}, fits: [] };
  window.FOREVER_ITEM_EFFECTS = { 20: { "Equip: Improves your chance to hit by 1%.": { inStats: true } } };
  assert.deepEqual(itemTooltip(withEnchant(mace, 5), "Main hand", NO_SWING), {
    title: "Runed Mace",
    titleClass: "quality-rare",
    subtitle: "Main hand · Mace",
    lines: [
      { className: "", text: "31.4 damage per second" },
      { className: "", text: "+11 Strength" },
      { className: "", text: "+10 Hit" },
      { className: "tooltip-effect", text: "Equip: Improves your chance to hit by 1%. — counted in the stats above" },
      { className: "tooltip-enchant", text: "Enchanted: Strength +4 — counted" }
    ]
  });
  assert.equal(itemTooltip(withEnchant(mace, 6), "Main hand", NO_SWING).lines[4].text, "Enchanted: Fishing +5 — not counted");
  assert.equal(itemTooltip(withEnchant(mace, 7), "Main hand", NO_SWING).lines[4].text, "Enchanted: an unknown enchant — not counted");
  const pendant = sampleItem({ id: 21, name: "Plain Pendant", quality: "COMMON", slot: "NECK", itemSubclass: "", stats: {}, effects: [] });
  assert.deepEqual(itemTooltip(pendant, "Neck", NO_SWING), { title: "Plain Pendant", titleClass: "quality-common", subtitle: "Neck", lines: [] });
  window.FOREVER_ITEM_EFFECTS = {};
});

test("the tooltip says an enchant that only adds armor is counted, on an item with armor and on one without", function armorOnlyEnchantTooltip() {
  const cloak = sampleItem({ id: 183, name: "Thick Cloak", slot: "CLOAK", armor: 40, stats: {}, effects: [] });
  resetPlanner([cloak]);
  window.FOREVER_ENCHANTS = { effects: { 5: { text: "Armor +60", armor: 60 } }, recipes: {}, items: {}, fits: [] };
  for (const worn of [cloak, Object.assign({}, cloak, { armor: undefined })]) {
    assert.deepEqual(lineTexts(itemTooltip(withEnchant(worn, 5), "Back", NO_SWING).lines), [["tooltip-enchant", "Enchanted: Armor +60 — counted"]]);
  }
});

test("the comparison tooltip counts the enchant of an upgrade and names it last", function comparisonNamesEnchant() {
  const gloves = sampleItem({ id: 182, name: "Quick Gloves", slot: "HAND", stats: { AGILITY: 5 }, effects: ["Equip: Something odd."] });
  const { character, snapshot } = resetPlanner([gloves]);
  window.FOREVER_ENCHANTS = { effects: { 5: { text: "Agility +7", stats: { AGILITY: 7 } } }, recipes: {}, items: {}, fits: [] };
  assert.deepEqual(lineTexts(comparisonTooltip(slotOf("HANDS"), snapshot, character, candidateOf(withEnchant(gloves, 5))).lines), [
    ["tooltip-better", "+12 Agility (+12)"],
    ["tooltip-effect", "Equip: Something odd. — not counted"],
    ["tooltip-enchant", "Enchanted: Agility +7 — counted"]
  ]);
});

test("an effect note names a stat bonus that needs no proc, mana from a Use, and cooldowns in seconds or minutes", function effectNotes() {
  const effects = ["Equip: Increases spell power by 12.", "Use: Restores 900 mana. (5 Min Cooldown)", "Use: Increases attack power by 90 for 15 sec.", "Use: Increases attack power by 180 for 15 sec. (1 Min, 30 Sec Cooldown)"];
  const trinket = sampleItem({ id: 30, name: "Odd Trinket", slot: "TRINKET", effects: effects });
  resetPlanner([trinket]);
  window.FOREVER_ITEM_EFFECTS = { 30: {
    [effects[0]]: { stats: { SPELL_POWER: 12 } },
    [effects[1]]: { everySeconds: 300, mana: 900 },
    [effects[2]]: { everySeconds: 45, buffs: [{ stat: "ATTACK_POWER", amount: 90, seconds: 15 }] },
    [effects[3]]: { everySeconds: 90, buffs: [{ stat: "ATTACK_POWER", amount: 180, seconds: 15 }] }
  } };
  assert.equal(effectNote(trinket, effects[0], NO_SWING), " — counted as +12 Spell power");
  assert.equal(effectNote(trinket, effects[1], NO_SWING), " — counted as +15 Mana per 5 sec (900 mana, every 5 min)");
  assert.equal(effectNote(trinket, effects[2], NO_SWING), " — counted as +30 Attack power (90 Attack power for 15 sec, every 45 sec)");
  assert.equal(effectNote(trinket, effects[3], NO_SWING), " — counted as +30 Attack power (180 Attack power for 15 sec, every 1.5 min)");
  window.FOREVER_ITEM_EFFECTS = {};
});

test("an upgrade's subtitle says whether you can use it now, from which level, or about which level", function optionSubtitles() {
  const { snapshot } = resetPlanner();
  const helm = sampleItem({ id: 7, name: "Helm", requiredLevel: 45, usableLevel: 45 });
  assert.equal(optionSubtitle(candidateOf(helm, { availableLevel: 43 }), snapshot), "Leather · usable now");
  assert.equal(optionSubtitle(candidateOf(helm, { availableLevel: 47 }), snapshot), "Leather · from level 47");
  assert.equal(optionSubtitle(candidateOf(helm, { availableLevel: 45 }), snapshot), "Leather · level 45");
  helm.levelEstimated = true;
  assert.equal(optionSubtitle(candidateOf(helm, { availableLevel: 45 }), snapshot), "Leather · about level 45");
  const ring = sampleItem({ id: 8, slot: "FINGER", itemSubclass: "Miscellaneous" });
  assert.equal(optionSubtitle(candidateOf(ring, { availableLevel: 43 }), snapshot), "usable now");
});

test("a loss shows only its amount in the spec's unit, and no change shows ±0", function gainViews() {
  const { character } = resetPlanner();
  const helm = sampleItem({ id: 8 });
  assert.deepEqual(gainView(candidateOf(helm, { gain: -5 }), character, slotOf("HEAD")), { share: "", amount: "-5 attack power", className: "upgrade-gain gain-negative" });
  assert.deepEqual(gainView(candidateOf(helm, { gain: 0 }), character, slotOf("HEAD")), { share: "", amount: "±0", className: "upgrade-gain" });
  assert.equal(slotGainBadge(candidateOf(helm, { gain: -5 }), character, slotOf("HEAD")), "");
});

test("a slot's badge shows at least 1% for any gain", function badgeAtLeastOnePercent() {
  const { character, snapshot } = resetPlanner();
  snapshot.equipment.HEAD = sampleItem({ id: 9, stats: { STRENGTH: 1000 } });
  assert.equal(slotGainBadge(candidateOf(sampleItem({ id: 10 }), { gain: 0.5 }), character, slotOf("HEAD")), "+1%");
});

test("the route badge names a dungeon that counts anywhere in grey, or the path zone or dungeon in its tier's colour for your side", function routeBadges() {
  resetPlanner();
  const helm = sampleItem({ id: 15 });
  assert.equal(routeBadge(candidateOf(helm), "HORDE"), null);
  assert.deepEqual(routeBadge(candidateOf(helm, { inQuestLog: true }), "HORDE"), { className: "route-badge tier-grey", text: "In your quest log" });
  assert.deepEqual(routeBadge(candidateOf(helm, { routeLeg: { zone: "Zul'Farrak", fromLevel: 44, toLevel: 60, anywhere: true } }), "HORDE"), { className: "route-badge tier-grey", text: "Dungeon: Zul'Farrak, from level 44" });
  assert.deepEqual(routeBadge(candidateOf(helm, { routeLeg: { zone: "Zul'Farrak", fromLevel: 44, toLevel: 46 } }), "HORDE"), { className: "route-badge tier-orange", text: "On your path: Zul'Farrak (44–46)" });
  assert.deepEqual(routeBadge(candidateOf(helm, { routeLeg: { zone: "Zul'Farrak", fromLevel: 44, toLevel: 46 } }), "ALLIANCE"), { className: "route-badge tier-yellow", text: "On your path: Zul'Farrak (44–46)" });
  assert.deepEqual(routeBadge(candidateOf(helm, { routeLeg: { zone: "Scarlet Library", fromLevel: 33, toLevel: 36 } }), "HORDE"), { className: "route-badge tier-orange", text: "On your path: Scarlet Library (33–36)" });
  assert.deepEqual(routeBadge(candidateOf(helm, { routeLeg: { zone: "Scarlet Library", fromLevel: 33, toLevel: 36 } }), "ALLIANCE"), { className: "route-badge tier-green", text: "On your path: Scarlet Library (33–36)" });
  assert.deepEqual(routeBadge(candidateOf(helm, { routeLeg: { zone: "Shadowfang Keep", fromLevel: 20, toLevel: 23 } }), "ALLIANCE"), { className: "route-badge tier-grey", text: "On your path: Shadowfang Keep (20–23)" });
  assert.deepEqual(routeBadge(candidateOf(helm, { routeLeg: { zone: "Tanaris", fromLevel: 44, toLevel: 48 } }), "HORDE"), { className: "route-badge tier-orange", text: "On your path: Tanaris (44–48)" });
  assert.deepEqual(routeBadge(candidateOf(helm, { routeLeg: { zone: "Feralas", fromLevel: 48, toLevel: 50 } }), "HORDE"), { className: "route-badge tier-green", text: "On your path: Feralas (48–50)" });
  assert.deepEqual(routeBadge(candidateOf(helm, { routeLeg: { zone: "Made-up Isle", fromLevel: 50, toLevel: 52 } }), "HORDE"), { className: "route-badge tier-grey", text: "On your path: Made-up Isle (50–52)" });
});

test("a pick in a path zone you leave too early says so", function leavesZoneTooEarly() {
  const boots = sampleItem({ id: 31, name: "Desert Boots", slot: "FEET", requiredLevel: 50, usableLevel: 50, sources: [{ type: "drop", npcId: 5, npc: "Named Scorpid", zone: "Tanaris" }] });
  const { character, snapshot } = resetPlanner([boots], { route: { startLevel: 45, legs: [{ zone: "Tanaris", toLevel: 48 }] } });
  snapshot.level = 45;
  assert.equal(offPathText(boots, snapshot, character), "You leave Tanaris before you can get it");
});

test("a pick whose quest has no known zone is simply not on your path", function questWithoutZone() {
  const boots = sampleItem({ id: 35, name: "Lost Boots", slot: "FEET", sources: [{ type: "quest", questId: 901, quest: "Somewhere Quest" }] });
  const { character, snapshot } = resetPlanner([boots], { route: { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 48 }] } });
  assert.equal(offPathText(boots, snapshot, character), "Not on your path");
});

test("an item without a reputation requirement has no reputation note", function noReputationNote() {
  const { snapshot } = resetPlanner();
  assert.equal(missingReputationText(sampleItem({ id: 32 }), snapshot, null), "");
});

test("without a quest giver or a place, a source has nothing to show on a map", function sourceWithoutPlace() {
  const { state } = resetPlanner();
  assert.equal(sourcePlace({ type: "quest", questId: 1 }), null);
  state.questie = questieDetails({});
  assert.equal(sourcePlace({ type: "quest" }), null);
  assert.equal(sourcePlace({ type: "quest", questId: 1 }), null);
  assert.equal(sourcePlace({ type: "world-drop", count: 40 }), null);
  assert.equal(sourcePlace({ type: "owned", place: "bags" }), null);
});

function leatherCraft(): CraftSource {
  return { type: "craft", profession: "Leatherworking", recipeId: 1, reagents: [{ id: 2318, quantity: 6 }, { id: 2320, quantity: 2 }] };
}

test("a crafted upgrade shows what its materials cost, and says when some or all have no price yet", function craftPrices() {
  const helm = sampleItem({ id: 33 });
  const { snapshot, state } = resetPlanner([helm]);
  window.FOREVER_CRAFTING_ITEMS = {};
  state.tsm = tsmPrices({ prices: { 2318: { buyNow: 0, listed: 0, usual: 100 } } });
  assert.deepEqual(rowPrices(helm, leatherCraft(), snapshot, 10, "attack power", null), [{ key: "craft", label: "Craft", copper: 600, note: "+ unpriced", title: "Some materials have no price yet" }]);
  state.tsm = tsmPrices({ prices: { 2318: { buyNow: 0, listed: 0, usual: 100 }, 2320: { buyNow: 0, listed: 0, usual: 20 } } });
  assert.deepEqual(rowPrices(helm, leatherCraft(), snapshot, 10, "attack power", null), [{ key: "craft", label: "Craft", copper: 640, note: "", title: "What its materials cost" }]);
  state.tsm = tsmPrices({ prices: {} });
  assert.deepEqual(rowPrices(helm, leatherCraft(), snapshot, 10, "attack power", null), [{ key: "craft", label: "Craft", copper: null, note: "no prices yet", title: "None of its materials has a price yet" }]);
  state.tsm = null;
  assert.deepEqual(rowPrices(helm, leatherCraft(), snapshot, 10, "attack power", null), []);
});

test("a random-suffix item's auction price is for any suffix, and a price without a gain has no gold per point", function suffixAuctionPrice() {
  const helm = sampleItem({ id: 34 });
  const { snapshot, state } = resetPlanner([helm]);
  window.FOREVER_CRAFTING_ITEMS = {};
  state.tsm = tsmPrices({ prices: { 34: listed(5000), 2318: { buyNow: 0, listed: 0, usual: 100 }, 2320: { buyNow: 0, listed: 0, usual: 20 } } });
  const suffixed = sampleItem({ id: 34, suffix: { bonusId: 1, name: "of the Monkey", stats: { AGILITY: 5 } } });
  assert.deepEqual(rowPrices(suffixed, null, snapshot, 10, "attack power", null), [{ key: "auction", label: "AH", copper: 5000, note: "any suffix", title: "One auction house price for every suffix" }]);
  assert.deepEqual(rowPrices(helm, leatherCraft(), snapshot, 0, "attack power", null).map(function brief(price) { return [price.label, price.copper, price.title]; }), [["AH", 5000, ""], ["Craft", 640, "What its materials cost"]]);
});

test("with the main hand empty, a two-hander's damage is all gain, even beside an off-hand weapon", function twoHanderBesideOffHandWeapon() {
  const { character, snapshot } = resetPlanner();
  snapshot.equipment.OFF_HAND = sampleItem({ id: 15, name: "Short Dagger", slot: "WEAPONOFFHAND", itemClass: "Weapon", itemSubclass: "Dagger", weapon: { damagePerSecond: 12 } });
  assert.deepEqual(lineTexts(comparisonTooltip(slotOf("MAIN_HAND"), snapshot, character, candidateOf(greatStaff())).lines)[0], ["tooltip-better", "42.5 damage per second (+42.5)"]);
});
