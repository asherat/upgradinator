import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { buildToc, encodeBase64, tocLine } from "./helpers/cbor.ts";
import { allowsRace, buildQuestieDetails } from "../web/src/questie.ts";
import { auction, candidateOf, inventoryCharacter, inventoryOf, listed, questieDetails, questieItem, sampleItem, slotOf, trainerRecipe, tsmPrices, useRecipes } from "./helpers/fixtures.ts";
import { activeSpec, bestArmorType, bestOwnedVariant, bestSuffixVariant, canUseItem, characterWeights, detectOffTalentSpecs, detectTalentHit, detectTalentSpecs, exactSlotGain, isWorthwhileGain, itemScore, itemWithSuffix, oneDecimal, specPreset, suitsSpec, weightsForSpec } from "../web/src/scoring.ts";
import { gearQuestieItemIds, itemById, itemsInGame } from "../web/src/item-catalog.ts";
import { isLevelEstimated, itemUsableLevel } from "../web/src/item-levels.ts";
import { forgetAllEntries } from "../web/src/keyed-cache.ts";
import { canTakeQuest, questLogQuests, completedQuests } from "../web/src/quest-access.ts";
import { isReputationWithinReach, meetsReputation, reputationRequirementText } from "../web/src/reputations.ts";
import { averageMaterialCost, cheapestCost, questMaterialsPrice } from "../web/src/source-costs.ts";
import { dungeonsNeeded, earliestSourceLevel, hasKnownSource, isBuyableOnAuctionHouse, isEasySource, isWithinGoldLimit, itemFaction, obtainableSources, skippableDungeons, sourcesForCharacter, unskippedSources } from "../web/src/sources.ts";
import { dropFinishedZones, isRouteActive } from "../web/src/route.ts";
import { candidateVerdict, compareUpgradeOptions, emptyBlockList, isOffPath, isUpgradeForAnySpec, weaponPartners, offPathCandidates, pairedUpgradeOptions, quickerOption, rankEverySlot, rankedCandidatesForSlot, reachProblem, routeAvailability, upgradeOptions } from "../web/src/upgrades.ts";
import { clampedLookahead, validatedSettings } from "../web/src/settings.ts";
import { STORAGE_KEYS, adoptSettings, selectedCharacter } from "../web/src/state.ts";
import { changeLookahead } from "../web/src/ui/play-controls.ts";
import { planGroups, togglePick } from "../web/src/ui/gear-plan.ts";
import { auctionOnlyText, describeSource, effectNote, gainView, goldShortOf, missingReputationText, offPathText, rowPrices, slotGainBadge, weaponTrainingText } from "../web/src/ui/upgrade-card.ts";
import { statLabel } from "../web/src/ui/tooltip.ts";
import type { Candidate, CraftSource, Item, ItemScan, ItemSource, QuestieQuest, RandomSuffix, SlotDefinition, Swing, TalentGroup, Weights } from "../web/src/types.ts";
import type { QuestieDetails } from "../web/src/questie.ts";
import type { GearCopy } from "../web/src/crafting-plan.ts";
import type { ItemPrice } from "../web/src/price-source.ts";

const LOOKAHEAD_LEVELS = 3;
const PLAIN_COPY = { bonusIds: [], enchantId: 0 };

function tsmPrice(usual: number, buyNow: number, listed: number): ItemPrice {
  return { buyNow: buyNow, listed: listed, usual: usual };
}

function questSource(questId: number, quest: string, zone: string): ItemSource {
  return { type: "quest", questId: questId, quest: quest, zone: zone };
}

function questQuest(overrides: Partial<QuestieQuest>): QuestieQuest {
  return Object.assign({ id: 1, name: "Quest", questLevel: 1, requiredLevel: 1, zone: "Badlands", faction: null, classes: 0, races: 0, exclusiveTo: [], requiredSkill: null, requiredReputation: null }, overrides);
}

function candidateName(candidate: Candidate): string {
  return candidate.item.name;
}

function sourceType(source: ItemSource): string {
  return source.type;
}

function isOwnedSource(source: ItemSource): boolean {
  return source.type === "owned";
}

test("weapon damage counts for the slot the weapon goes in", function countsWeaponDamagePerSlot() {
  resetPlanner();
  const weights = { MAIN_HAND_DPS: 10, OFF_HAND_DPS: 2, RANGED_DPS: 5 };
  const sword = sampleItem({ slot: "WEAPON", weapon: { damagePerSecond: 10 } });
  const bow = sampleItem({ slot: "RANGED", weapon: { damagePerSecond: 10 } });
  assert.equal(itemScore(sword, weights, "MAIN_HAND"), 100);
  assert.equal(itemScore(sword, weights, "OFF_HAND"), 20);
  assert.equal(itemScore(bow, weights, "RANGED"), 50);
});

test("plain attack power on an item counts as ranged attack power too", function countsAttackPowerAsRanged() {
  resetPlanner();
  const weights = { RANGED_ATTACK_POWER: 1, AGILITY: 2 };
  assert.equal(itemScore(sampleItem({ stats: { ATTACK_POWER: 20 } }), weights, "HEAD"), 20);
  assert.equal(itemScore(sampleItem({ stats: { ATTACK_POWER: 20, RANGED_ATTACK_POWER: 20 } }), weights, "HEAD"), 20);
  assert.equal(itemScore(sampleItem({ stats: { ATTACK_POWER: 20 } }), { AGILITY: 2 }, "HEAD"), 0);
});

test("a score rounds the same way in whatever order its stats add up", function roundsTheSameInAnyOrder() {
  assert.equal(oneDecimal(6.125 * 10), 61.3);
  assert.equal(oneDecimal(61.249999999999986), 61.3);
  assert.equal(oneDecimal(61.2499), 61.2);
});

test("a random-suffix item is scored as its best suffix", function scoresBestSuffix() {
  resetPlanner();
  const helmet = sampleItem({
    randomSuffixes: [
      { bonusId: 1, name: "of the Owl", stats: { INTELLECT: 13, SPIRIT: 13 } },
      { bonusId: 2, name: "of the Tiger", stats: { AGILITY: 13, STRENGTH: 13 } }
    ]
  });
  const best = bestSuffixVariant(helmet, { AGILITY: 2, STRENGTH: 2 }, "HEAD");
  assert.equal(best.name, "Sample of the Tiger");
  assert.equal(best.suffix?.bonusId, 2);
});

test("a random-suffix item you own is scored as the best suffix you own, else as its best suffix", function scoresOwnedSuffix() {
  resetPlanner();
  const owl = { bonusId: 1, name: "of the Owl", stats: { INTELLECT: 13, SPIRIT: 13 } };
  const tiger = { bonusId: 2, name: "of the Tiger", stats: { AGILITY: 13, STRENGTH: 13 } };
  const helmet = sampleItem({ randomSuffixes: [owl, tiger] });
  const weights = { AGILITY: 2, STRENGTH: 2 };
  assert.equal(bestOwnedVariant(helmet, [itemWithSuffix(helmet, owl)], weights, "HEAD").name, "Sample of the Owl");
  assert.equal(bestOwnedVariant(helmet, [], weights, "HEAD").name, "Sample of the Tiger");
});

test("the suffix versions of an item follow a new item list", function suffixesFollowItems() {
  resetPlanner();
  const helmet = sampleItem({ randomSuffixes: [{ bonusId: 1, name: "of the Owl", stats: { AGILITY: 5 } }] });
  assert.equal(bestSuffixVariant(helmet, { AGILITY: 1 }, "HEAD").name, "Sample of the Owl");
  helmet.randomSuffixes = [{ bonusId: 2, name: "of the Tiger", stats: { AGILITY: 5 } }];
  window.FOREVER_ITEMS = [helmet];
  assert.equal(bestSuffixVariant(helmet, { AGILITY: 1 }, "HEAD").name, "Sample of the Tiger");
});

test("a point of main stat scores as the spec's strongest one, and twice for healers and tanks", function scoresMainStat() {
  const { character, snapshot } = resetPlanner();
  snapshot.level = 60;
  function pointsOf(specKey: string): number {
    return weightsForSpec(character, snapshot, specKey).MAIN_STAT_POINTS;
  }
  const presets = window.GAME_RULES.specPresets;
  assert.equal(pointsOf("druid-feral-cat"), presets["feral-cat"].weights.AGILITY);
  assert.equal(pointsOf("paladin-retribution"), presets["paladin-retribution"].weights.STRENGTH);
  assert.deepEqual([pointsOf("druid-balance"), pointsOf("mage-frost")], [1, 1]);
  assert.deepEqual([pointsOf("druid-restoration"), pointsOf("druid-feral-bear"), pointsOf("warrior-protection")], [2, 2, 2]);
  snapshot.level = 30;
  assert.equal(pointsOf("druid-feral-cat"), presets["feral-cat"].weights.STRENGTH);
});

function specWeights(className: string, specKey: string, level: number, points: Record<string, number>): Weights {
  const { character, snapshot } = resetPlanner(null, { playstyle: "dungeons" });
  Object.assign(snapshot, { className: className, level: level, talentSpecs: [specKey], talentPoints: [points] });
  return weightsForSpec(character, snapshot, specKey);
}

test("damage a talent gives from Intellect counts only with enough points in that talent's tree", function countsTalentIntellect() {
  const hunter = window.GAME_RULES.specPresets["hunter-beast-mastery"];
  const carefulAim = (window.GAME_RULES.specs["hunter-beast-mastery"].talents || [])[0].weight;
  function hunterIntellect(points: Record<string, number>): number {
    return specWeights("Hunter", "hunter-beast-mastery", 60, points).INTELLECT;
  }
  assert.equal(hunterIntellect({ "Beast Mastery": 51 }), hunter.weights.INTELLECT);
  assert.equal(hunterIntellect({ "Beast Mastery": 46, Marksmanship: 5 }), hunter.weights.INTELLECT);
  assert.ok(closeTo(hunterIntellect({ "Beast Mastery": 44, Marksmanship: 7 }), hunter.weights.INTELLECT + carefulAim * 0.4));
  assert.ok(closeTo(hunterIntellect({ "Beast Mastery": 31, Marksmanship: 20 }), hunter.weights.INTELLECT + carefulAim));
  function shamanIntellect(enhancement: number): number {
    return specWeights("Shaman", "shaman-enhancement", 60, { Enhancement: enhancement }).INTELLECT;
  }
  assert.ok(shamanIntellect(5) < shamanIntellect(8));
  assert.ok(closeTo(shamanIntellect(8), shamanIntellect(20)));
  assert.ok(shamanIntellect(20) < shamanIntellect(22));
});

test("with every point in the talents, Intellect and Spirit are worth what the simulator gives them with its builds", function keepsSimulatorWeights() {
  assert.ok(closeTo(specWeights("Mage", "mage-arcane", 60, { Arcane: 31 }).INTELLECT, 1));
  assert.ok(closeTo(specWeights("Hunter", "hunter-marksmanship", 60, { Marksmanship: 41 }).INTELLECT, 1.56));
  assert.ok(closeTo(specWeights("Shaman", "shaman-enhancement", 60, { Enhancement: 43 }).INTELLECT, 2.21));
  assert.ok(closeTo(specWeights("Paladin", "paladin-retribution", 60, { Retribution: 40 }).INTELLECT, 1.11));
  assert.ok(closeTo(specWeights("Priest", "priest-holy", 60, { Holy: 31 }).SPIRIT, 0.3));
});

test("every talent a spec counts has a place in the tree and a stat the spec weighs", function namesKnownTalents() {
  for (const [specKey, spec] of Object.entries(window.GAME_RULES.specs)) {
    for (const talent of spec.talents || []) {
      assert.ok(window.GAME_RULES.talentPlaces[talent.name] !== undefined, specKey + " " + talent.name);
      assert.ok(specPreset(specKey).weights[talent.stat] > 0, specKey + " " + talent.stat);
    }
  }
});

test("a Beast Mastery hunter without the Intellect talent keeps the staff with more Agility", function keepsAgilityStaff() {
  const spiderLeg = sampleItem({ id: 74, slot: "TWOHWEAPON", stats: { AGILITY: 9, SPIRIT: 5 } });
  const orgrimmarStaff = sampleItem({ id: 75, slot: "TWOHWEAPON", stats: { AGILITY: 6, INTELLECT: 6, SPELL_POWER: 18 } });
  const weights = specWeights("Hunter", "hunter-beast-mastery", 21, { "Beast Mastery": 12 });
  assert.ok(itemScore(spiderLeg, weights, "MAIN_HAND") > itemScore(orgrimmarStaff, weights, "MAIN_HAND") * 1.2);
});

test("a level 20 warrior gains more from Strength than from the same Agility and a bit, a level 60 one from Agility", function weighsCritFromAgilityByLevel() {
  const strongBelt = sampleItem({ id: 76, slot: "WAIST", stats: { STRENGTH: 10 } });
  const agileBelt = sampleItem({ id: 77, slot: "WAIST", stats: { AGILITY: 14 } });
  function prefersAgility(level: number): boolean {
    const weights = specWeights("Warrior", "warrior-arms", level, {});
    return itemScore(agileBelt, weights, "WAIST") > itemScore(strongBelt, weights, "WAIST");
  }
  assert.equal(prefersAgility(20), false);
  assert.equal(prefersAgility(60), true);
});

test("the crit and dodge a point of Agility or Intellect gives count by level, the rest of its worth doesn't", function countsCritPartByLevel() {
  const presets = window.GAME_RULES.specPresets;
  function lost(className: string, specKey: string, statKey: string): number {
    return specWeights(className, specKey, 60, {})[statKey] - specWeights(className, specKey, 30, {})[statKey];
  }
  assert.ok(closeTo(lost("Druid", "druid-feral-cat", "AGILITY"), presets["feral-cat"].weights.CRIT_RATING * 14 * 0.05 / 2));
  assert.ok(closeTo(lost("Hunter", "hunter-marksmanship", "AGILITY"), presets["hunter-marksmanship"].weights.CRIT_RATING * 14 * 0.0189 / 2));
  assert.ok(closeTo(lost("Mage", "mage-fire", "INTELLECT"), presets["mage-fire"].weights.CRIT_RATING * 14 * 0.0167 / 2));
  const bear = presets["feral-bear"].weights;
  assert.ok(closeTo(lost("Druid", "druid-feral-bear", "AGILITY"), (bear.CRIT_RATING * 14 + bear.DODGE_RATING * 12) * 0.05 / 2));
  assert.ok(closeTo(lost("Shaman", "shaman-enhancement", "AGILITY"), presets["shaman-enhancement"].weights.AGILITY / 2));
  assert.equal(lost("Hunter", "hunter-marksmanship", "INTELLECT"), 0);
});

test("every spec preset weighs the stat its gain badge counts in at exactly 1", function everyPresetWeighsItsUnit() {
  const unitStats: Record<string, string[]> = { "attack power": ["ATTACK_POWER", "RANGED_ATTACK_POWER"], "spell power": ["SPELL_POWER"], healing: ["SPELL_HEALING_DONE"], stamina: ["STAMINA"] };
  for (const [name, preset] of Object.entries(window.GAME_RULES.specPresets)) {
    assert.ok(unitStats[preset.unit].some(function weighsOne(stat) { return preset.weights[stat] === 1; }), name);
  }
});

test("a caster's schools of damage add up to its spell damage", function schoolsAddUp() {
  const schools = ["ARCANE", "FIRE", "FROST", "HOLY", "NATURE", "SHADOW"];
  for (const [name, preset] of Object.entries(window.GAME_RULES.specPresets)) {
    if (preset.unit === "spell power") {
      const total = schools.reduce(function add(sum, school) { return sum + (preset.weights["BONUS_STAT_" + school + "_DAMAGE_DONE"] || 0); }, 0);
      assert.ok(Math.abs(total - preset.weights.SPELL_DAMAGE_DONE) < 0.015, name);
    }
  }
});

test("an Arcane mage keeps Intellect over a little spell power, a Frost mage doesn't", function weighsIntellectBySpec() {
  const presets = window.GAME_RULES.specPresets;
  const intellect = sampleItem({ stats: { INTELLECT: 9, SPELL_POWER: 5 } });
  const spellPower = sampleItem({ stats: { INTELLECT: 4, SPELL_POWER: 7 } });
  function prefersIntellect(preset: string): boolean {
    const weights = presets[preset].weights;
    return itemScore(intellect, weights, "FEET") > itemScore(spellPower, weights, "FEET");
  }
  assert.equal(prefersIntellect("mage-arcane"), true);
  assert.equal(prefersIntellect("mage-frost"), false);
});

test("rogues and ferals weigh the physical damage some gear adds to every hit", function weighsPhysicalDamage() {
  const presets = window.GAME_RULES.specPresets;
  const weighing = Object.keys(presets).filter(function weighsIt(name) { return presets[name].weights.BONUS_STAT_PHYSICAL_DAMAGE_DONE > 0; });
  assert.deepEqual(weighing, ["feral-cat", "feral-bear", "rogue-combat", "rogue-assassination", "rogue-subtlety"]);
  assert.equal(itemScore(sampleItem({ stats: { AGILITY: 1, BONUS_STAT_PHYSICAL_DAMAGE_DONE: 2 } }), { AGILITY: 2, BONUS_STAT_PHYSICAL_DAMAGE_DONE: 8 }, "FINGER"), 18);
});

function closeTo(actual: number, expected: number): boolean {
  return Math.abs(actual - expected) < 0.000001;
}

function hitItem(id: number, slot: string, hitRating: number): Item {
  return sampleItem({ id: id, slot: slot, stats: { HIT_RATING: hitRating } });
}

test("questing halves expertise and caps hit at mobs your level, and a PvP realm keeps stamina worth something", function questingCapsHit() {
  const { character, snapshot } = resetPlanner(null, { playstyle: "questing" });
  snapshot.level = 60;
  const cat = window.GAME_RULES.specPresets["feral-cat"].weights;
  const questing = characterWeights(character, snapshot);
  assert.equal(questing.HIT_RATING, cat.HIT_RATING);
  assert.equal(questing.EXPERTISE_RATING, cat.EXPERTISE_RATING * 0.5);
  assert.equal(questing.HIT_ROOM_RATING, 50);
  snapshot.ruleset = "PvP";
  const stamina = characterWeights(character, snapshot).STAMINA;
  assert.ok(Math.abs(stamina - cat.AGILITY * 0.6) < 0.001);
  snapshot.ruleset = "RP-PvP";
  assert.ok(Math.abs(characterWeights(character, snapshot).STAMINA - cat.AGILITY * 0.6) < 0.001);
  snapshot.ruleset = "RP";
  assert.equal(characterWeights(character, snapshot).STAMINA, questing.STAMINA);
});

test("a caster's wand damage counts up to level 20 when questing, so a weaker wand is no upgrade", function wandDamageCountsEarly() {
  const strongWand = sampleItem({ id: 5, slot: "RANGEDRIGHT", itemClass: "Weapon", itemSubclass: "Wand", weapon: { damagePerSecond: 22.3 } });
  const weakWand = sampleItem({ id: 6, slot: "RANGEDRIGHT", itemClass: "Weapon", itemSubclass: "Wand", weapon: { damagePerSecond: 15.8 }, stats: { SPELL_POWER: 2 } });
  const { character, snapshot } = resetPlanner(null, { playstyle: "questing" });
  Object.assign(snapshot, { className: "Warlock", talentSpecs: ["warlock-affliction"], level: 20, equipment: { RANGED: strongWand } });
  function weakWandGain(): number {
    return exactSlotGain(slotOf("RANGED"), snapshot, weakWand, characterWeights(character, snapshot));
  }
  assert.ok(closeTo(weakWandGain(), -4.5));
  snapshot.level = 21;
  assert.ok(closeTo(weakWandGain(), 2));
  snapshot.level = 20;
  character.playstyle = "dungeons";
  assert.ok(closeTo(weakWandGain(), 2));
});

test("at level 60 dungeons use the preset's hit and expertise as they are, capped at a boss's", function dungeonsCapHitAtBosses() {
  const { character, snapshot } = resetPlanner(null, { playstyle: "dungeons" });
  snapshot.level = 60;
  const cat = window.GAME_RULES.specPresets["feral-cat"].weights;
  const dungeons = characterWeights(character, snapshot);
  assert.equal(dungeons.HIT_RATING, cat.HIT_RATING);
  assert.equal(dungeons.EXPERTISE_RATING, cat.EXPERTISE_RATING);
  assert.equal(dungeons.HIT_ROOM_RATING, 80);
  snapshot.ruleset = "PvP";
  assert.equal(characterWeights(character, snapshot).STAMINA, cat.STAMINA);
});

test("hit counts only until the cap, after what talents and the rest of your gear give", function hitCountsUntilTheCap() {
  const { character, snapshot } = resetPlanner(null, { playstyle: "questing" });
  snapshot.level = 60;
  snapshot.talentHit = [{ melee: 3, spell: 0 }];
  snapshot.equipment.HEAD = hitItem(2, "HEAD", 10);
  const weights = characterWeights(character, snapshot);
  assert.ok(closeTo(exactSlotGain(slotOf("HANDS"), snapshot, hitItem(3, "HAND", 20), weights), 10 * weights.HIT_RATING));
  assert.ok(closeTo(exactSlotGain(slotOf("HEAD"), snapshot, hitItem(4, "HEAD", 30), weights), 10 * weights.HIT_RATING));
  snapshot.talentHit = [{ melee: 5, spell: 0 }];
  assert.ok(closeTo(exactSlotGain(slotOf("HANDS"), snapshot, hitItem(3, "HAND", 20), characterWeights(character, snapshot)), 0));
});

test("hit past the cap gains nothing at any level, not even a rounding leftover", function hitPastTheCapGainsNothing() {
  const { character, snapshot } = resetPlanner(null, { playstyle: "questing" });
  snapshot.talentHit = [{ melee: 5, spell: 0 }];
  for (let level = 1; level <= 60; level += 1) {
    snapshot.level = level;
    const gain = exactSlotGain(slotOf("HANDS"), snapshot, hitItem(3, "HAND", 20), characterWeights(character, snapshot));
    assert.ok(gain <= 0, "level " + level);
  }
});

test("a two-hander with the stats of the pair you wear gains nothing at any level", function twoHanderTiesWornPair() {
  const { character, snapshot } = resetPlanner(null, { playstyle: "dungeons" });
  snapshot.equipment.MAIN_HAND = sampleItem({ id: 5, slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Mace", stats: { STRENGTH: 3, CRIT_RATING: 7 } });
  snapshot.equipment.OFF_HAND = sampleItem({ id: 6, slot: "HOLDABLE", stats: { AGILITY: 4, CRIT_RATING: 5 } });
  const staff = sampleItem({ id: 7, slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Staff", stats: { STRENGTH: 3, AGILITY: 4, CRIT_RATING: 12 } });
  for (let level = 10; level <= 60; level += 1) {
    snapshot.level = level;
    const weights = characterWeights(character, snapshot);
    const gain = exactSlotGain(slotOf("MAIN_HAND"), snapshot, staff, weights);
    assert.ok(gain === 0 || Math.abs(gain) >= 0.1, "level " + level + ": " + gain);
  }
});

test("a dual-wielder keeps half of hit past the cap, for the auto-attacks the off hand misses", function dualWieldersKeepHalf() {
  const { character, snapshot } = resetPlanner(null, { playstyle: "questing" });
  snapshot.level = 60;
  snapshot.talentHit = [{ melee: 5, spell: 0 }];
  snapshot.equipment.OFF_HAND = sampleItem({ id: 5, slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Dagger" });
  const weights = characterWeights(character, snapshot);
  assert.ok(closeTo(exactSlotGain(slotOf("HANDS"), snapshot, hitItem(3, "HAND", 20), weights), 10 * weights.HIT_RATING));
  const staff = sampleItem({ id: 6, slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Staff", stats: { HIT_RATING: 20 } });
  assert.ok(closeTo(exactSlotGain(slotOf("MAIN_HAND"), snapshot, staff, weights), 0));
});

test("a weapon goes in the off hand only from the level the class learns to dual-wield", function offHandWeaponsWait() {
  const sword = sampleItem({ id: 72, name: "Spare Sword", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Sword", usableLevel: 5, requiredLevel: 5, weapon: { damagePerSecond: 20, speed: 2 }, sources: [questSource(972, "Sword Quest", "Durotar")] });
  const { character, snapshot, state } = resetPlanner([sword], { playstyle: "questing" });
  function offHandsAt(className: string, specKey: string, level: number): string[] {
    snapshot.className = className;
    snapshot.talentSpecs = [specKey];
    snapshot.level = level;
    return rankedCandidatesForSlot(slotOf("OFF_HAND"), snapshot, character, LOOKAHEAD_LEVELS, state).map(function nameAndLevel(candidate) {
      return candidate.item.name + " " + candidate.availableLevel;
    });
  }
  for (const [className, specKey, learnedAt] of [["Rogue", "rogue-combat", 10], ["Warrior", "warrior-fury", 20], ["Hunter", "hunter-survival", 20]] as [string, string, number][]) {
    assert.deepEqual(offHandsAt(className, specKey, learnedAt - LOOKAHEAD_LEVELS - 1), [], className + " can't learn it soon");
    assert.deepEqual(offHandsAt(className, specKey, learnedAt - LOOKAHEAD_LEVELS), ["Spare Sword " + learnedAt], className + " learns it within the look-ahead");
    assert.deepEqual(offHandsAt(className, specKey, learnedAt), ["Spare Sword " + learnedAt]);
  }
  assert.deepEqual(offHandsAt("Shaman", "shaman-enhancement", 60), [], "shamans never learn it");
});

test("a second copy of the worn main hand is suggested for the off hand, unless only one can be worn or the main hand gets better", function suggestsSecondCopy() {
  const dagger = sampleItem({ id: 73, name: "Good Dagger", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Dagger", weapon: { damagePerSecond: 40, speed: 2 }, sources: [{ type: "drop", npcId: 73, npc: "Dagger Boss", zone: "Tanaris" }] });
  const better = sampleItem({ id: 74, name: "Better Dagger", slot: "WEAPONMAINHAND", itemClass: "Weapon", itemSubclass: "Dagger", weapon: { damagePerSecond: 60, speed: 2 }, sources: [questSource(974, "Dagger Quest", "Tanaris")] });
  const weak = sampleItem({ id: 75, name: "Weak Dagger", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Dagger", weapon: { damagePerSecond: 10, speed: 2 } });
  function offHandBeside(items: Item[], offHand: Item): string | undefined {
    const { character, snapshot, state } = resetPlanner(items, { playstyle: "questing" });
    snapshot.className = "Rogue";
    snapshot.talentSpecs = ["rogue-combat"];
    snapshot.equipment = { MAIN_HAND: dagger, OFF_HAND: offHand };
    return rankEverySlot(snapshot, character, LOOKAHEAD_LEVELS, state).optionsBySlot.OFF_HAND?.best.item.name;
  }
  assert.equal(offHandBeside([dagger, weak], weak), "Good Dagger");
  assert.equal(offHandBeside([dagger, weak], dagger), undefined, "both hands have it");
  assert.equal(offHandBeside([dagger, weak, better], weak), undefined, "the one you take off moves over");
  const limits = window.FOREVER_ITEM_LIMITS;
  window.FOREVER_ITEM_LIMITS = { categories: {}, unique: [73] };
  assert.equal(offHandBeside([dagger, weak], weak), undefined, "only one can be worn");
  window.FOREVER_ITEM_LIMITS = limits;
});

test("a worn item with a better random suffix in your bags is suggested, one to buy or with the same suffix isn't", function suggestsBetterSpare() {
  const tiger = { bonusId: 901, name: "of the Tiger", stats: { AGILITY: 20 } };
  const owl = { bonusId: 902, name: "of the Owl", stats: { INTELLECT: 20 } };
  const helmet = sampleItem({ id: 76, name: "Plain Helmet", randomSuffixes: [tiger, owl] });
  const { character, snapshot, state } = resetPlanner([helmet], { playstyle: "questing" });
  snapshot.faction = "Horde";
  function holdInBags(bonusId: number): void {
    state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 76: 1 }, gearCopies: { bags: { 76: [{ bonusIds: [bonusId], enchantId: 0 }] } } })]);
  }
  function ranked(): string[] {
    return rankedCandidatesForSlot(slotOf("HEAD"), snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName);
  }
  state.tsm = tsmPrices({ prices: { 76: auction(100) } });
  snapshot.equipment.HEAD = itemWithSuffix(helmet, owl);
  assert.deepEqual(ranked(), [], "one to buy");
  holdInBags(tiger.bonusId);
  assert.deepEqual(ranked(), ["Plain Helmet of the Tiger"]);
  holdInBags(owl.bonusId);
  assert.deepEqual(ranked(), [], "the same suffix");
});

test("rogues use one-handed axes, and no two-handed ones", function roguesUseAxes() {
  const { snapshot, state } = resetPlanner();
  snapshot.className = "Rogue";
  assert.equal(canUseItem(sampleItem({ slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Axe" }), snapshot, state), true);
  assert.equal(canUseItem(sampleItem({ slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Axe" }), snapshot, state), false);
});

test("the ranking leaves out hit past the cap", function rankingLeavesOutHitPastTheCap() {
  const hitGloves = sampleItem({ id: 70, name: "Hit Gloves", slot: "HAND", stats: { HIT_RATING: 20 }, sources: [questSource(970, "Glove Quest", "Tanaris")] });
  const agileGloves = sampleItem({ id: 71, name: "Agile Gloves", slot: "HAND", stats: { AGILITY: 5 }, sources: [questSource(971, "Other Glove Quest", "Tanaris")] });
  const { character, snapshot, state } = resetPlanner([hitGloves, agileGloves], { playstyle: "questing" });
  function ranked(): string[] {
    return rankedCandidatesForSlot(slotOf("HANDS"), snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName);
  }
  assert.deepEqual(ranked(), ["Hit Gloves", "Agile Gloves"]);
  snapshot.talentHit = [{ melee: 5, spell: 0 }];
  assert.deepEqual(ranked(), ["Agile Gloves"]);
});

test("a spell spec counts spell hit from talents against the spell cap, and the off spec its own talents", function spellSpecsUseSpellHit() {
  const { character, snapshot } = resetPlanner(null, { playstyle: "questing" });
  snapshot.level = 60;
  snapshot.talentSpecs = ["druid-feral-cat", "druid-balance"];
  snapshot.talentHit = [{ melee: 5, spell: 0 }, { melee: 0, spell: 3 }];
  assert.equal(characterWeights(character, snapshot).HIT_ROOM_RATING, 0);
  character.spec = "druid-balance";
  const balance = characterWeights(character, snapshot);
  assert.equal(balance.HIT_ROOM_RATING, 10);
  assert.ok(closeTo(exactSlotGain(slotOf("HANDS"), snapshot, hitItem(3, "HAND", 20), balance), 10 * balance.HIT_RATING));
});

test("druids can't use plate, and anyone can wear rings", function checksProficiencies() {
  const { snapshot, state } = resetPlanner();
  assert.equal(canUseItem(sampleItem({ itemSubclass: "Plate" }), snapshot, state), false);
  assert.equal(canUseItem(sampleItem({ itemSubclass: "Leather" }), snapshot, state), true);
  assert.equal(canUseItem(sampleItem({ slot: "FINGER", itemSubclass: "Miscellaneous" }), snapshot, state), true);
});

test("hunters get no thrown weapons, which their shots can't use; warriors and rogues do", function huntersGetNoThrownWeapons() {
  const { snapshot, state } = resetPlanner();
  const thrown = sampleItem({ slot: "THROWN", itemClass: "Weapon", itemSubclass: "Thrown" });
  const bow = sampleItem({ slot: "RANGED", itemClass: "Weapon", itemSubclass: "Bow" });
  snapshot.className = "Hunter";
  assert.equal(canUseItem(thrown, snapshot, state), false);
  assert.equal(canUseItem(bow, snapshot, state), true);
  for (const className of ["Warrior", "Rogue"]) {
    snapshot.className = className;
    assert.equal(canUseItem(thrown, snapshot, state), true, className);
  }
});

test("gear that needs a profession is only for a character with that profession at that skill", function checksNeededProfession() {
  const goggles = sampleItem({ skill: "Requires Engineering (245)" });
  const { snapshot, state } = resetPlanner([goggles]);
  assert.equal(canUseItem(goggles, snapshot, state), false);
  snapshot.professions = [{ name: "Engineering", skillPoints: 244 }];
  assert.equal(canUseItem(goggles, snapshot, state), false);
  snapshot.professions = [{ name: "Engineering", skillPoints: 245 }];
  assert.equal(canUseItem(goggles, snapshot, state), true);
});

test("the gold limit ignores AH prices when nothing is listed", function ignoresAuctionPricesForGoldLimit() {
  const vendorItem = sampleItem({ id: 7, vendorPrice: 500000 });
  const { character, snapshot, state } = resetPlanner([vendorItem], { maxGoldPerUpgrade: 20 });
  state.tsm = tsmPrices({ prices: { 7: tsmPrice(150000, 0, 0) } });
  state.questie = questieDetails({ items: { 7: questieItem([{ type: "vendor", npc: "Trader", zone: "Orgrimmar", friendlyTo: "AH" }]) } });
  assert.equal(cheapestCost(vendorItem, snapshot, character, state), 500000);
  assert.equal(isWithinGoldLimit(cheapestCost(vendorItem, snapshot, character, state), character), false);
});

test("a quest that asks for items you can buy costs those items: shown as Mats, held to the gold limit and the red coin", function costsQuestMaterials() {
  const cap = sampleItem({ id: 60, sources: [{ type: "quest", questId: 900, quest: "The Cap", zone: "Eastern Plaguelands" }] });
  const { character, snapshot, state } = resetPlanner([cap], { maxGoldPerUpgrade: 20 });
  window.FOREVER_CRAFTING_ITEMS = { 5000: { name: "Arcane Crystal" } } as unknown as typeof window.FOREVER_CRAFTING_ITEMS;
  state.questie = buildQuestieDetails(buildToc([
    tocLine("Quest-900-S", encodeBase64({ 1: "The Cap" })),
    tocLine("Quest-900-10", encodeBase64({ 3: [[5000, ""], [5001, ""]] })),
    tocLine("Quest-900-8", encodeBase64(["Bring 3 Arcane Crystals and the Sealed Letter."])),
    tocLine("Item-5000-S", encodeBase64({ 1: "Arcane Crystal" })),
    tocLine("Item-5001-S", encodeBase64({ 1: "Sealed Letter" }))
  ]), [], {}, [900]);
  forgetAllEntries();
  assert.equal(cheapestCost(cap, snapshot, character, state), 0);
  assert.equal(questMaterialsPrice(cap, snapshot, character, state), null);
  state.tsm = tsmPrices({ prices: { 5000: tsmPrice(80000, 0, 0) } });
  forgetAllEntries();
  assert.equal(cheapestCost(cap, snapshot, character, state), 240000);
  assert.equal(questMaterialsPrice(cap, snapshot, character, state), 240000);
  assert.equal(isWithinGoldLimit(cheapestCost(cap, snapshot, character, state), character), false);
  snapshot.money = 100000;
  assert.equal(goldShortOf(cap, snapshot, character), 100000);
  const prices = rowPrices(cap, null, snapshot, 10, "attack power", questMaterialsPrice(cap, snapshot, character, state));
  assert.deepEqual(prices.map(function brief(price) { return [price.label, price.copper]; }), [["Mats", 240000]]);
});

test("gear a trade-camp vendor sells for Merchant's Favor has no gold vendor source", function skipsFavorVendorGear() {
  const tabard = sampleItem({ id: 9, vendorPrice: 500 });
  const { character, snapshot, state } = resetPlanner([tabard]);
  state.questie = questieDetails({ items: { 9: questieItem([{ type: "vendor", npcId: 256729, npc: "Camp Vendor", friendlyTo: "A" }, { type: "vendor", npcId: 248196, npc: "Camp Vendor", friendlyTo: "H" }]) } });
  assert.deepEqual(sourcesForCharacter(tabard, snapshot, character, state).map(sourceType), []);
  assert.equal(cheapestCost(tabard, snapshot, character, state), null);
});

test("a listed item costs its cheapest listing, not its usual price", function costsCheapestListing() {
  const blade = sampleItem({ id: 8 });
  const { character, snapshot, state } = resetPlanner([blade]);
  state.tsm = tsmPrices({ prices: { 8: tsmPrice(26700, 31000, 4) } });
  assert.equal(cheapestCost(blade, snapshot, character, state), 31000);
});

test("a vendor sells an item only when its gold price and the vendor's place are known", function vendorNeedsPriceAndPlace() {
  const priced = sampleItem({ id: 10, vendorPrice: 500 });
  const unpriced = sampleItem({ id: 11 });
  const placeless = sampleItem({ id: 12, vendorPrice: 500 });
  const { character, snapshot, state } = resetPlanner([priced, unpriced, placeless], { maxGoldPerUpgrade: 1 });
  const vendor = { type: "vendor" as const, npcId: 7, npc: "Trader", zone: "Orgrimmar", friendlyTo: "AH" };
  state.questie = questieDetails({ items: { 10: questieItem([vendor]), 11: questieItem([vendor]), 12: questieItem([Object.assign({}, vendor, { zone: "" })]) } });
  const sold = sourcesForCharacter(priced, snapshot, character, state);
  assert.deepEqual(sold.map(sourceType), ["vendor"]);
  assert.equal(isEasySource(sold[0], snapshot, character), true);
  assert.equal(hasKnownSource(unpriced, snapshot, character, state), false);
  assert.equal(hasKnownSource(placeless, snapshot, character, state), false);
});

test("a vendor doesn't count for gear that needs a PvP rank", function vendorNeedsPvpRank() {
  const cloak = sampleItem({ id: 10, vendorPrice: 500 });
  const { character, snapshot, state } = resetPlanner([cloak]);
  state.questie = questieDetails({ items: { 10: questieItem([{ type: "vendor", npcId: 7, npc: "Quartermaster", zone: "Orgrimmar", friendlyTo: "AH" }]) } });
  assert.equal(hasKnownSource(cloak, snapshot, character, state), true);
  window.FOREVER_VENDOR_REPUTATIONS = { items: {}, templates: {}, pvpRanked: [10] };
  try {
    assert.equal(hasKnownSource(cloak, snapshot, character, state), false);
  } finally {
    window.FOREVER_VENDOR_REPUTATIONS = undefined;
  }
});

test("random-suffix items are never bought on the AH", function neverBuysSuffixOnAuctionHouse() {
  const maul = sampleItem({ id: 9 });
  const { character, snapshot, state } = resetPlanner([maul]);
  state.tsm = tsmPrices({ prices: { 9: tsmPrice(26700, 26000, 4) } });
  const tiger = itemWithSuffix(maul, { bonusId: 1, name: "of the Tiger", stats: {} });
  assert.equal(isBuyableOnAuctionHouse(maul, character, state), true);
  assert.equal(isBuyableOnAuctionHouse(tiger, character, state), false);
  assert.equal(cheapestCost(tiger, snapshot, character, state), null);
});

test("trash drops and containers don't count, boss drops do", function skipsTrashAndContainers() {
  const trash = sampleItem({ id: 20 });
  const boss = sampleItem({ id: 21 });
  const chest = sampleItem({ id: 22 });
  const { character, snapshot, state } = resetPlanner([trash, boss, chest]);
  const trashDrops: ItemSource[] = [1, 2, 3].map(function trashMob(id) { return { type: "drop", npcId: id, npc: "Brute", zone: "Tanaris" }; });
  trashDrops.push({ type: "more-drops", count: 5 });
  state.questie = questieDetails({ items: {
    20: questieItem(trashDrops),
    21: questieItem([{ type: "drop", npcId: 9, npc: "Boss", zone: "Zul'Farrak" }]),
    22: questieItem([{ type: "object", name: "Solid Chest", zone: "Tanaris" }])
  } });
  assert.equal(hasKnownSource(trash, snapshot, character, state), false);
  assert.equal(hasKnownSource(boss, snapshot, character, state), true);
  assert.equal(hasKnownSource(chest, snapshot, character, state), false);
});

test("a skipped dungeon's drops stop counting", function skippedDungeonStopsCounting() {
  const item = sampleItem({ id: 30 });
  const { snapshot, character, state } = resetPlanner([item]);
  state.questie = questieDetails({ items: { 30: questieItem([{ type: "drop", npcId: 9, npc: "Boss", zone: "Zul'Farrak" }]) } });
  assert.equal(hasKnownSource(item, snapshot, character, state), true);
  character.skippedDungeons = ["Zul'Farrak"];
  assert.equal(hasKnownSource(item, snapshot, character, state), false);
  assert.ok(dungeonsNeeded(item, snapshot, character, state).has("Zul'Farrak"));
});

test("a dungeon only the other side can enter gives nothing", function otherSidesDungeonGivesNothing() {
  const stockadeDrop = sampleItem({ id: 31 });
  const chasmDrop = sampleItem({ id: 32 });
  const { snapshot, character, state } = resetPlanner([stockadeDrop, chasmDrop]);
  state.questie = questieDetails({ items: {
    31: questieItem([{ type: "drop", npcId: 9, npc: "Convict", zone: "The Stockade" }]),
    32: questieItem([{ type: "drop", npcId: 10, npc: "Trogg", zone: "Ragefire Chasm" }])
  } });
  assert.equal(hasKnownSource(stockadeDrop, snapshot, character, state), false);
  assert.equal(hasKnownSource(chasmDrop, snapshot, character, state), true);
  const alliance = Object.assign({}, snapshot, { factionType: "ALLIANCE" });
  assert.equal(hasKnownSource(stockadeDrop, alliance, character, state), true);
  assert.equal(hasKnownSource(chasmDrop, alliance, character, state), false);
});

test("on a route, a quest reward counts from the quest's level", function questRewardCountsFromQuestLevel() {
  const item = sampleItem({ id: 40, usableLevel: 40, sources: [{ type: "quest", questId: 500, quest: "Late Quest", zone: "Tanaris", level: 48 }] });
  const { character, snapshot, state } = resetPlanner([item]);
  character.route = { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 50 }] };
  const availability = routeAvailability(item, snapshot, character, state);
  assert.equal(availability?.level, 48);
  assert.equal(availability?.leg?.zone, "Tanaris");
});

test("on a route, an item you can buy now still names the path leg of its quest, but not a vendor's zone", function buyableItemKeepsPathLeg() {
  const listed = sampleItem({ id: 46, usableLevel: 40, sources: [{ type: "quest", questId: 502, quest: "Late Quest", zone: "Tanaris", level: 48 }] });
  const vendorOnly = sampleItem({ id: 47, usableLevel: 40, sources: [{ type: "vendor", npcId: 8, npc: "Trader", zone: "Tanaris", price: 5000 }] });
  const { character, snapshot, state } = resetPlanner([listed, vendorOnly]);
  character.route = { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 50 }] };
  state.tsm = tsmPrices({ prices: { 46: { buyNow: 30000, listed: 4, usual: 30000 } } });
  const availability = routeAvailability(listed, snapshot, character, state);
  assert.equal(availability?.level, 40);
  assert.equal(availability?.leg?.zone, "Tanaris");
  assert.deepEqual(routeAvailability(vendorOnly, snapshot, character, state), { level: 40, leg: null });
});

test("on a route, a vendor over the gold limit doesn't make up for a drop off the path", function vendorOverLimitIsNoWayAroundPath() {
  const vendor: ItemSource = { type: "vendor", npcId: 8, npc: "Trader", zone: "Feralas", price: 50000 };
  const gloves = sampleItem({ id: 48, slot: "HAND", stats: { AGILITY: 20 }, sources: [vendor, { type: "drop", npcId: 9, npc: "Rare Ogre", zone: "Feralas" }] });
  const belt = sampleItem({ id: 49, slot: "WAIST", stats: { AGILITY: 20 }, sources: [vendor] });
  const { character, snapshot, state } = resetPlanner([gloves, belt], { maxGoldPerUpgrade: 10 });
  character.route = { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 50 }] };
  assert.equal(typeof candidateVerdict(slotOf("HANDS"), gloves, snapshot, character, LOOKAHEAD_LEVELS, state), "object");
  character.maxGoldPerUpgrade = 4;
  assert.equal(candidateVerdict(slotOf("HANDS"), gloves, snapshot, character, LOOKAHEAD_LEVELS, state), "off-path");
  assert.equal(candidateVerdict(slotOf("WAIST"), belt, snapshot, character, LOOKAHEAD_LEVELS, state), "gold-limit");
  assert.equal(isOffPath(belt, snapshot, character, state), false, "a pick only a vendor sells is never off the path");
});

test("an elite quest counts from its required level, since you can group up for it", function eliteQuestCountsFromRequiredLevel() {
  const chest = sampleItem({ id: 42, slot: "CHEST", usableLevel: 40, sources: [questSource(793, "Broken Alliances", "Badlands")] });
  const { character, snapshot, state } = resetPlanner([chest]);
  const brokenAlliances = questQuest({ id: 793, name: "Broken Alliances", requiredLevel: 40, questLevel: 50, zone: "Badlands", faction: "HORDE" });
  state.questie = questieDetails({ items: { 42: questieItem([], { quests: [brokenAlliances] }) } });
  character.route = { startLevel: 38, legs: [{ zone: "Badlands", toLevel: 45 }] };
  assert.equal(routeAvailability(chest, snapshot, character, state), null);
  window.FOREVER_ELITE_QUEST_IDS = [793];
  forgetAllEntries();
  const availability = routeAvailability(chest, snapshot, character, state);
  assert.equal(availability?.level, 40);
  assert.equal(availability?.leg?.zone, "Badlands");
  const source = obtainableSources(chest, snapshot, character, state)[0];
  assert.equal(source.elite, true);
  assert.equal(source.questLevel, 50);
});

test("a quest reward with no level requirement is usable from the level the quest can be picked up", function questRewardUsableFromPickUpLevel() {
  const chest = sampleItem({ id: 43, slot: "CHEST", itemLevel: 57, usableLevel: 52, levelEstimated: true });
  const { character, snapshot, state } = resetPlanner([chest]);
  const hardQuest = questQuest({ id: 794, name: "Hard Quest", requiredLevel: 40, questLevel: 50, zone: "Badlands" });
  state.questie = questieDetails({ items: { 43: questieItem([], { quests: [hardQuest] }) } });
  forgetAllEntries();
  assert.equal(itemUsableLevel(chest, snapshot, state), 40);
  assert.equal(earliestSourceLevel(chest, snapshot, character, state), 50);
});

test("without a leveling path, a dungeon's items count from the level the group finder opens it at", function dungeonLevelWithoutPath() {
  const ring = sampleItem({ id: 44, name: "Troll Ring", slot: "FINGER", itemSubclass: "Miscellaneous", usableLevel: 38, sources: [{ type: "drop", npcId: 9, npc: "Troll Boss", zone: "Zul'Farrak" }] });
  const amulet = sampleItem({ id: 45, name: "Troll Amulet", slot: "NECK", itemSubclass: "Miscellaneous", usableLevel: 38, sources: [questSource(795, "Troll Quest", "Zul'Farrak")] });
  const { character, snapshot, state } = resetPlanner([ring, amulet]);
  snapshot.level = 38;
  assert.equal(earliestSourceLevel(ring, snapshot, character, state), 44);
  assert.equal(earliestSourceLevel(amulet, snapshot, character, state), 44);
  assert.deepEqual(rankedCandidatesForSlot(slotOf("FINGER_1"), snapshot, character, LOOKAHEAD_LEVELS, state), []);
});

test("in Dungeons mode a quest or drop counts only from a dungeon, even before a path is picked", function dungeonsModeCountsOnlyDungeons() {
  const rareDrop = sampleItem({ id: 57, name: "Rare Spawn Helm", stats: { AGILITY: 20 }, sources: [{ type: "drop", npcId: 7, npc: "Rare Spawn", zone: "Tanaris" }] });
  const worldQuest = sampleItem({ id: 58, name: "Desert Helm", stats: { AGILITY: 18 }, sources: [questSource(706, "Desert Errand", "Tanaris")] });
  const dungeonDrop = sampleItem({ id: 59, name: "Troll Helm", stats: { AGILITY: 16 }, sources: [{ type: "drop", npcId: 9, npc: "Troll Boss", zone: "Zul'Farrak" }] });
  const listedDrop = sampleItem({ id: 60, name: "Traded Helm", stats: { AGILITY: 14 }, sources: [{ type: "drop", npcId: 8, npc: "Other Rare", zone: "Tanaris" }] });
  const { character, snapshot, state } = resetPlanner([rareDrop, worldQuest, dungeonDrop, listedDrop], { playstyle: "dungeons" });
  snapshot.level = 44;
  state.tsm = tsmPrices({ prices: { 60: tsmPrice(30000, 30000, 4) } });
  assert.deepEqual(rankedCandidatesForSlot(slotOf("HEAD"), snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName), ["Troll Helm", "Traded Helm"]);
  assert.equal(isOffPath(rareDrop, snapshot, character, state), true, "a world drop you already picked is marked");
  assert.equal(isOffPath(dungeonDrop, snapshot, character, state), false);
  character.playstyle = "questing";
  assert.deepEqual(rankedCandidatesForSlot(slotOf("HEAD"), snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName), ["Rare Spawn Helm", "Desert Helm", "Troll Helm", "Traded Helm"]);
  assert.equal(isOffPath(rareDrop, snapshot, character, state), false);
});

test("in Dungeons mode with a path, only the dungeons on it count", function dungeonsModeCountsPathDungeons() {
  const keepCollar = sampleItem({ id: 64, name: "Keep Collar", slot: "NECK", itemSubclass: "Miscellaneous", usableLevel: 20, stats: { AGILITY: 10 }, sources: [{ type: "drop", npcId: 3914, npc: "Rethilgore", zone: "Shadowfang Keep" }] });
  const cavernEye = sampleItem({ id: 65, name: "Cavern Eye", slot: "NECK", itemSubclass: "Miscellaneous", usableLevel: 20, stats: { AGILITY: 8 }, sources: [{ type: "drop", npcId: 3671, npc: "Lady Anacondra", zone: "Wailing Caverns" }] });
  const { character, snapshot, state } = resetPlanner([keepCollar, cavernEye], { playstyle: "dungeons", route: { startLevel: 22, legs: [{ zone: "Wailing Caverns", toLevel: 24 }] } });
  snapshot.level = 22;
  assert.deepEqual(rankedCandidatesForSlot(slotOf("NECK"), snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName), ["Cavern Eye"]);
  assert.equal(isOffPath(keepCollar, snapshot, character, state), true);
  assert.equal(offPathText(keepCollar, snapshot, character), "Shadowfang Keep isn't on your path");
  character.route = { startLevel: 22, legs: [{ zone: "Silverpine Forest", toLevel: 24 }] };
  assert.deepEqual(rankedCandidatesForSlot(slotOf("NECK"), snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName), ["Keep Collar", "Cavern Eye"], "a path without a dungeon still counts every dungeon");
  character.route = { startLevel: 22, legs: [{ zone: "Wailing Caverns", toLevel: 24 }] };
  character.playstyle = "questing";
  assert.deepEqual(rankedCandidatesForSlot(slotOf("NECK"), snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName), ["Keep Collar", "Cavern Eye"], "while questing, every dungeon still counts");
  assert.equal(isOffPath(keepCollar, snapshot, character, state), false);
});

test("a dungeon leg that starts before the dungeon opens counts its drops from the level it opens", function earlyDungeonLegCountsFromOpening() {
  const keepCollar = sampleItem({ id: 64, name: "Keep Collar", slot: "NECK", itemSubclass: "Miscellaneous", usableLevel: 10, stats: { AGILITY: 10 }, sources: [{ type: "drop", npcId: 3914, npc: "Rethilgore", zone: "Shadowfang Keep" }] });
  const { character, snapshot, state } = resetPlanner([keepCollar], { playstyle: "dungeons", route: { startLevel: 12, legs: [{ zone: "Shadowfang Keep", toLevel: 22 }] } });
  snapshot.level = 12;
  assert.equal(routeAvailability(keepCollar, snapshot, character, state)?.level, 20);
  snapshot.level = 21;
  character.route = { startLevel: 21, legs: [{ zone: "Shadowfang Keep", toLevel: 24 }] };
  assert.equal(routeAvailability(keepCollar, snapshot, character, state)?.level, 21);
});

test("while questing, a quest of your own class counts wherever you level, from its level; another class's, a city's, or one in Dungeons mode doesn't", function ownClassQuestsCountAnywhere() {
  const classCloak = sampleItem({ id: 182, name: "Grove Cloak", slot: "BACK", itemSubclass: "Cloth", usableLevel: 40, stats: { AGILITY: 10 }, sources: [{ type: "quest", questId: 902, quest: "Grove Lesson", zone: "Druid", level: 44 }] });
  const otherClassCloak = sampleItem({ id: 183, name: "Shield Cloak", slot: "BACK", itemSubclass: "Cloth", usableLevel: 40, stats: { AGILITY: 9 }, sources: [questSource(903, "Shield Lesson", "Warrior")] });
  const cityCloak = sampleItem({ id: 184, name: "City Cloak", slot: "BACK", itemSubclass: "Cloth", usableLevel: 40, stats: { AGILITY: 8 }, sources: [questSource(904, "City Errand", "Orgrimmar")] });
  const { character, snapshot, state } = resetPlanner([classCloak, otherClassCloak, cityCloak], { playstyle: "questing", route: { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 48 }] } });
  assert.deepEqual(routeAvailability(classCloak, snapshot, character, state), { level: 44, leg: null });
  assert.equal(isOffPath(classCloak, snapshot, character, state), false);
  assert.deepEqual(sourcesForCharacter(otherClassCloak, snapshot, character, state), []);
  assert.equal(isOffPath(cityCloak, snapshot, character, state), true);
  character.playstyle = "dungeons";
  assert.equal(isOffPath(classCloak, snapshot, character, state), true);
});

test("without Questie or a path another class's quest reward isn't suggested, your own class's is", function leavesOutOtherClassQuests() {
  const shieldCloak = sampleItem({ id: 187, name: "Shield Cloak", slot: "CLOAK", itemSubclass: "Cloth", usableLevel: 40, stats: { AGILITY: 20 }, sources: [questSource(903, "Shield Lesson", "Warrior")] });
  const groveCloak = sampleItem({ id: 188, name: "Grove Cloak", slot: "CLOAK", itemSubclass: "Cloth", usableLevel: 40, stats: { AGILITY: 10 }, sources: [questSource(902, "Grove Lesson", "Druid")] });
  const { character, snapshot, state } = resetPlanner([shieldCloak, groveCloak], { playstyle: "questing" });
  assert.equal(state.questie, null);
  assert.deepEqual(rankedCandidatesForSlot(slotOf("BACK"), snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName), ["Grove Cloak"]);
});

test("another class's quest stays left out when Questie files it under a zone on your path and names no class", function keepsOtherClassQuestOut() {
  const shieldCloak = sampleItem({ id: 189, name: "Shield Cloak", slot: "CLOAK", itemSubclass: "Cloth", usableLevel: 40, stats: { AGILITY: 20 }, sources: [questSource(907, "Shield Lesson", "Warrior")] });
  const { character, snapshot, state } = resetPlanner([shieldCloak], { playstyle: "questing", route: { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 48 }] } });
  state.questie = questieDetails({ items: { 189: questieItem([], { quests: [questQuest({ id: 907, name: "Shield Lesson", questLevel: 44, requiredLevel: 40, zone: "Tanaris" })] }) } });
  assert.deepEqual(sourcesForCharacter(shieldCloak, snapshot, character, state), []);
});

test("a class quest Battle.net names no zone for counts wherever you level too, by the class Questie files it under", function unzonedClassQuestCountsAnywhere() {
  const classCloak = sampleItem({ id: 186, name: "Feather Cloak", slot: "BACK", itemSubclass: "Cloth", usableLevel: 40, stats: { AGILITY: 10 }, sources: [questSource(906, "Feather Lesson", "")] });
  const { character, snapshot, state } = resetPlanner([classCloak], { playstyle: "questing", route: { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 48 }] } });
  state.questie = buildQuestieDetails(buildToc([tocLine("Quest-906-S", encodeBase64({ 1: "Feather Lesson", 4: 40, 5: 44, 7: 1024, 17: -263 }))]), [], {}, [906]);
  assert.deepEqual(routeAvailability(classCloak, snapshot, character, state), { level: 44, leg: null });
  togglePick("BACK", classCloak);
  assert.deepEqual(planGroups(character, snapshot).map(function titleOf(group) { return group.title; }), ["Druid"]);
});

test("a quest you already carry counts whatever the path says, in Dungeons mode too, and its pick goes under the quest's zone", function carriedQuestCountsOffPath() {
  const boots = sampleItem({ id: 185, name: "Marsh Boots", slot: "FEET", usableLevel: 40, stats: { AGILITY: 10 }, sources: [questSource(905, "Marsh Errand", "Wetlands")] });
  const { character, snapshot, state } = resetPlanner([boots], { playstyle: "questing", route: { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 48 }] } });
  const feet = slotOf("FEET");
  assert.equal(isOffPath(boots, snapshot, character, state), true);
  assert.deepEqual(rankedCandidatesForSlot(feet, snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName), []);
  snapshot.questLog = [{ questId: 905, complete: false }];
  forgetAllEntries();
  assert.deepEqual(routeAvailability(boots, snapshot, character, state), { level: 40, leg: null, inQuestLog: true });
  assert.equal(isOffPath(boots, snapshot, character, state), false);
  assert.equal(reachProblem(boots, snapshot, character, state), null);
  assert.deepEqual(rankedCandidatesForSlot(feet, snapshot, character, LOOKAHEAD_LEVELS, state).map(function brief(candidate) { return [candidate.item.name, candidate.routeLeg, candidate.inQuestLog]; }), [["Marsh Boots", null, true]]);
  togglePick("FEET", boots);
  assert.deepEqual(planGroups(character, snapshot).map(function titleOf(group) { return group.title; }), ["Wetlands"]);
  character.playstyle = "dungeons";
  assert.equal(isOffPath(boots, snapshot, character, state), false, "in Dungeons mode a carried quest isn't 'not from a dungeon'");
  assert.deepEqual(rankedCandidatesForSlot(feet, snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName), ["Marsh Boots"]);
  snapshot.questLog = [];
  forgetAllEntries();
  assert.equal(isOffPath(boots, snapshot, character, state), true, "once it leaves the log it's off the path again");
});

test("a carried quest's reward still has to be usable within the look-ahead, and a quest on your path keeps its path badge", function carriedQuestKeepsOtherRules() {
  const lateBoots = sampleItem({ id: 186, name: "Late Marsh Boots", slot: "FEET", usableLevel: 50, requiredLevel: 50, stats: { AGILITY: 10 }, sources: [questSource(906, "Late Errand", "Wetlands")] });
  const sandBoots = sampleItem({ id: 187, name: "Sand Boots", slot: "FEET", usableLevel: 44, requiredLevel: 44, stats: { AGILITY: 9 }, sources: [questSource(907, "Sand Errand", "Tanaris")] });
  const { character, snapshot, state } = resetPlanner([lateBoots, sandBoots], { playstyle: "questing", route: { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 48 }] } });
  snapshot.questLog = [{ questId: 906, complete: false }, { questId: 907, complete: false }];
  forgetAllEntries();
  const ranked = rankedCandidatesForSlot(slotOf("FEET"), snapshot, character, LOOKAHEAD_LEVELS, state);
  assert.deepEqual(ranked.map(function brief(candidate) { return [candidate.item.name, String(candidate.routeLeg && candidate.routeLeg.zone), Boolean(candidate.inQuestLog)]; }), [["Sand Boots", "Tanaris", false]]);
});

test("a carried quest counts from the reward's usable level when its zone is a later leg of the path, or when there is no path", function carriedQuestCountsFromUsableLevel() {
  const fernBoots = sampleItem({ id: 188, name: "Fern Boots", slot: "FEET", usableLevel: 44, requiredLevel: 44, stats: { AGILITY: 10 }, sources: [{ type: "quest", questId: 908, quest: "Fern Errand", zone: "Feralas", level: 47 }] });
  const { character, snapshot, state } = resetPlanner([fernBoots], { playstyle: "questing", route: { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 48 }, { zone: "Feralas", toLevel: 52 }] } });
  const feet = slotOf("FEET");
  assert.equal(routeAvailability(fernBoots, snapshot, character, state)?.level, 48);
  snapshot.questLog = [{ questId: 908, complete: false }];
  forgetAllEntries();
  const availability = routeAvailability(fernBoots, snapshot, character, state);
  assert.equal(availability?.level, 44);
  assert.equal(availability?.leg?.zone, "Feralas");
  assert.equal(availability?.inQuestLog, undefined);
  assert.deepEqual(rankedCandidatesForSlot(feet, snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName), ["Fern Boots"]);
  character.route = { startLevel: null, legs: [] };
  snapshot.level = 40;
  forgetAllEntries();
  assert.equal(earliestSourceLevel(fernBoots, snapshot, character, state), 44);
  assert.deepEqual(rankedCandidatesForSlot(feet, snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName), []);
  snapshot.level = 41;
  forgetAllEntries();
  assert.deepEqual(rankedCandidatesForSlot(feet, snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName), ["Fern Boots"]);
});

test("a zone visited twice counts on its later visit too", function countsLaterVisit() {
  const item = sampleItem({ id: 41, usableLevel: 50, sources: [questSource(501, "Return", "Tanaris")] });
  const { character, snapshot, state } = resetPlanner([item]);
  character.route = { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 45 }, { zone: "Feralas", toLevel: 48 }, { zone: "Tanaris", toLevel: 52 }] };
  const availability = routeAvailability(item, snapshot, character, state);
  assert.notEqual(availability, null);
  assert.equal(availability?.leg?.fromLevel, 48);
});

test("a vendor's faction doesn't hide an item that also drops", function vendorFactionKeepsDrops() {
  const item = sampleItem({ id: 50 });
  const { state } = resetPlanner([item]);
  const questie = questieDetails({ items: { 50: questieItem([{ type: "vendor", npc: "Quartermaster", friendlyTo: "A" }, { type: "drop", npcId: 9, npc: "Boss", zone: "Zul'Farrak" }], { vendorFaction: "ALLIANCE" }) } });
  state.questie = questie;
  assert.equal(itemFaction(item, state), null);
  questie.items[50].sources.pop();
  assert.equal(itemFaction(item, state), "ALLIANCE");
});

test("a battleground reward needs the standing the game asks for, with the faction of the vendor on your side", function battlegroundRewardNeedsStanding() {
  const item = sampleItem({ id: 19590, name: "Forest Stalker's Bracers", slot: "WRIST" });
  const { character, snapshot, state } = resetPlanner([item]);
  window.FOREVER_VENDOR_REPUTATIONS = { items: { 19590: 7 }, templates: { 1514: [890, "Silverwing Sentinels"], 1515: [889, "Warsong Outriders"] } };
  state.questie = questieDetails({ items: { 19590: questieItem([{ type: "vendor", npc: "Illiyana Moonblaze", friendlyTo: "A", factionTemplate: 1514 }, { type: "vendor", npc: "Kelm Hargunth", friendlyTo: "H", factionTemplate: 1515 }]) } });
  snapshot.factionType = "HORDE";
  snapshot.reputations = { 889: 3 };
  assert.equal(isReputationWithinReach(item, snapshot, state), false);
  assert.equal(reputationRequirementText(item, snapshot, state), "Requires Warsong Outriders - Exalted (you're Neutral)");
  const wrist = slotOf("WRIST");
  assert.equal(offPathCandidates(wrist, snapshot, character, [item], state)[0].item.name, "Forest Stalker's Bracers");
  assert.equal(offPathText(item, snapshot, character), "Requires Warsong Outriders - Exalted (you're Neutral)");
  assert.equal(missingReputationText(item, snapshot, reachProblem(item, snapshot, character, state)), "");
  assert.equal(missingReputationText(item, snapshot, null), "Requires Warsong Outriders - Exalted (you're Neutral)");
  snapshot.reputations = { 889: 6 };
  assert.equal(isReputationWithinReach(item, snapshot, state), true);
  assert.equal(meetsReputation(item, snapshot, state), false);
  snapshot.factionType = "ALLIANCE";
  snapshot.reputations = { 890: 7 };
  assert.equal(meetsReputation(item, snapshot, state), true);
  assert.equal(reputationRequirementText(item, snapshot, state), "Requires Silverwing Sentinels - Exalted (you have it)");
  window.FOREVER_VENDOR_REPUTATIONS = undefined;
});

test("the levels ahead typed above the upgrades are saved, kept between 0 and 10", function changesLookahead() {
  const { state } = resetPlanner();
  changeLookahead("6");
  assert.equal(state.settings.lookaheadLevels, 6);
  assert.equal(JSON.parse(localStorage.getItem(STORAGE_KEYS.settings) || "{}").lookaheadLevels, 6);
  changeLookahead("40");
  assert.equal(state.settings.lookaheadLevels, 10);
  changeLookahead("");
  assert.equal(state.settings.lookaheadLevels, 0);
});

test("imported settings get a sane lookahead and gold limit", function validatesImportedSettings() {
  resetPlanner();
  const settings = validatedSettings({
    lookaheadLevels: "99",
    characters: [{ slug: "a", displayName: "A", maxGoldPerUpgrade: "lots" }]
  });
  assert.ok(settings);
  assert.equal(settings.lookaheadLevels, 10);
  assert.equal(settings.characters[0].maxGoldPerUpgrade, null);
  assert.deepEqual(Array.from(settings.characters[0].skippedDungeons ?? []), []);
  assert.equal(clampedLookahead("-3"), 3);
});

test("a plan's pick with a bad enchant is kept without it, and a good one keeps its enchant", function dropsBadEnchant() {
  resetPlanner();
  const picks = [{ itemId: 1, enchantId: 66 }, { itemId: 2, enchantId: "66" }, { itemId: 3, enchantId: -1 }, { itemId: 4, enchantId: 1.5 }, { itemId: 5, enchantId: null }, { itemId: 6, suffixName: "of the Owl" }];
  const settings = validatedSettings({ characters: [{ slug: "a", displayName: "A", plans: { "druid-feral-cat": { FEET: picks, HEAD: { itemId: 7, enchantId: 0 } } } }] });
  assert.ok(settings);
  assert.deepEqual(settings.characters[0].plans, {
    "druid-feral-cat": {
      FEET: [{ itemId: 1, enchantId: 66 }, { itemId: 2 }, { itemId: 3 }, { itemId: 4 }, { itemId: 5 }, { itemId: 6, suffixName: "of the Owl" }],
      HEAD: [{ itemId: 7 }]
    }
  });
});

test("imported settings that skip or route through a split instance name its parts", function renamesImportedInstances() {
  const { state } = resetPlanner();
  const settings = validatedSettings({
    characters: [{ slug: "a", displayName: "A", skippedDungeons: ["Dire Maul"], route: { startLevel: 54, legs: [{ zone: "Blackrock Spire", toLevel: 58 }] } }]
  });
  assert.ok(settings);
  adoptSettings(settings);
  assert.deepEqual(state.settings.characters[0].skippedDungeons, ["Dire Maul (East)", "Dire Maul (North)", "Dire Maul (West)"]);
  assert.deepEqual(state.settings.characters[0].route?.legs, [{ zone: "Lower Blackrock Spire", toLevel: 58 }]);
});

function scarletQuestie(): ReturnType<typeof buildQuestieDetails> {
  const toc = buildToc([
    tocLine("Quest-1053-S", encodeBase64({ 1: "In the Name of the Light", 4: 34, 5: 40, 17: 796 })),
    tocLine("Quest-1053-10", encodeBase64([[[3974], [3975]]])),
    tocLine("Quest-1049-S", encodeBase64({ 1: "Compendium of the Fallen", 4: 28, 5: 38, 17: 796 })),
    tocLine("Quest-1049-10", encodeBase64({ 2: [[19283]] })),
    tocLine("Quest-7462-S", encodeBase64({ 1: "The Treasure of the Shen'dralar", 4: 56, 5: 60, 17: 2557 })),
    tocLine("Quest-7462-2", encodeBase64([[14358]])),
    tocLine("Quest-7462-3", encodeBase64({ 2: [179517] }))
  ]);
  return buildQuestieDetails(toc, [], { 796: "Scarlet Monastery", 2557: "Dire Maul" }, [1049, 1053, 7462]);
}

test("a dungeon quest counts from its required level, but not before its part opens", function dungeonQuestCountsFromRequiredLevel() {
  const orb = sampleItem({ id: 54, name: "Library Orb", usableLevel: 35, sources: [questSource(1049, "Compendium of the Fallen", "Scarlet Monastery")] });
  const charm = sampleItem({ id: 55, name: "Library Charm", slot: "NECK", itemSubclass: "Miscellaneous", usableLevel: 25, sources: [questSource(1049, "Compendium of the Fallen", "Scarlet Monastery")] });
  const { character, snapshot, state } = resetPlanner([orb, charm]);
  state.questie = scarletQuestie();
  forgetAllEntries();
  const source = obtainableSources(orb, snapshot, character, state)[0];
  assert.equal(source.dungeon, "Scarlet Library");
  assert.equal(source.level, 28);
  assert.equal(source.questLevel, 38);
  assert.equal(earliestSourceLevel(charm, snapshot, character, state), 33, "not before the Library opens");
  character.route = { startLevel: 33, legs: [{ zone: "Scarlet Library", toLevel: 36 }] };
  const availability = routeAvailability(orb, snapshot, character, state);
  assert.equal(availability?.leg?.zone, "Scarlet Library");
  assert.equal(availability?.level, 35);
});

test("in a split instance a drop counts from its boss's part, and a quest from the latest part its objectives need, else its givers' part", function countsSplitInstanceParts() {
  const armoryDrop = sampleItem({ id: 46, name: "Champion's Helm", usableLevel: 30, sources: [{ type: "drop", npcId: 3975, npc: "Herod", zone: "Scarlet Monastery" }] });
  const graveyardDrop = sampleItem({ id: 47, name: "Haunted Helm", usableLevel: 25, sources: [{ type: "drop", npcId: 3983, npc: "Interrogator Vishas", zone: "Scarlet Monastery" }] });
  const unlistedDrop = sampleItem({ id: 48, name: "Monk Helm", usableLevel: 25, sources: [{ type: "drop", npcId: 4540, npc: "Scarlet Monk", zone: "Scarlet Monastery" }] });
  const questReward = sampleItem({ id: 49, name: "Light Helm", usableLevel: 30, sources: [questSource(1053, "In the Name of the Light", "Scarlet Monastery")] });
  const treasure = sampleItem({ id: 51, name: "Treasure Helm", usableLevel: 50, sources: [questSource(7462, "The Treasure of the Shen'dralar", "Dire Maul")] });
  const { character, snapshot, state } = resetPlanner([armoryDrop, graveyardDrop, unlistedDrop, questReward, treasure]);
  state.questie = scarletQuestie();
  forgetAllEntries();
  assert.equal(obtainableSources(armoryDrop, snapshot, character, state)[0].dungeon, "Scarlet Armory");
  assert.equal(earliestSourceLevel(armoryDrop, snapshot, character, state), 36);
  assert.equal(earliestSourceLevel(graveyardDrop, snapshot, character, state), 30);
  assert.equal(obtainableSources(unlistedDrop, snapshot, character, state)[0].dungeon, "Scarlet Graveyard", "a creature no part lists counts for the first part");
  assert.equal(obtainableSources(questReward, snapshot, character, state)[0].dungeon, "Scarlet Armory");
  assert.equal(obtainableSources(treasure, snapshot, character, state)[0].dungeon, "Dire Maul (West)");
  assert.deepEqual(skippableDungeons(armoryDrop, snapshot, character, state), ["Scarlet Armory"]);
  character.skippedDungeons = ["Scarlet Graveyard"];
  forgetAllEntries();
  assert.equal(obtainableSources(armoryDrop, snapshot, character, state).length, 1, "skipping one part leaves the others");
  assert.deepEqual(obtainableSources(graveyardDrop, snapshot, character, state), []);
});

test("without Questie a quest in a split instance counts for its first part", function questPartWithoutQuestie() {
  const questReward = sampleItem({ id: 52, name: "Light Helm", usableLevel: 30, sources: [questSource(1053, "In the Name of the Light", "Scarlet Monastery")] });
  const { character, snapshot, state } = resetPlanner([questReward]);
  assert.equal(obtainableSources(questReward, snapshot, character, state)[0].dungeon, "Scarlet Graveyard");
  assert.equal(obtainableSources(sampleItem({ id: 53, sources: [questSource(5, "Desert Quest", "Tanaris")] }), snapshot, character, state)[0].dungeon, undefined, "sources outside a split instance get no part");
});

test("the quicker option prefers an easy source you can use now", function prefersEasySource() {
  const { character, snapshot, state } = resetPlanner();
  const dropBest = candidateOf(sampleItem({ id: 60, name: "Boss Helm" }), { availableLevel: 43, gain: 30 });
  const questHelm = candidateOf(sampleItem({ id: 61, name: "Quest Helm", sources: [questSource(700, "Helm Quest", "Tanaris")] }), { availableLevel: 43, gain: 10 });
  assert.equal(quickerOption(dropBest, [dropBest, questHelm], snapshot, character, state)?.item.name, "Quest Helm");
  assert.equal(quickerOption(questHelm, [questHelm, dropBest], snapshot, character, state), null);
});

test("the quicker option takes only sources that count, and while questing no elite or dungeon quest", function quickerTakesCountedEasyQuests() {
  const { character, snapshot, state } = resetPlanner(null, { playstyle: "questing" });
  const dropBest = candidateOf(sampleItem({ id: 62, name: "Boss Helm" }), { availableLevel: 43, gain: 30 });
  const eliteHelm = candidateOf(sampleItem({ id: 63, name: "Elite Helm", sources: [Object.assign(questSource(701, "Elite Quest", "Tanaris"), { elite: true })] }), { availableLevel: 43, gain: 20 });
  const dungeonHelm = candidateOf(sampleItem({ id: 64, name: "Dungeon Quest Helm", sources: [questSource(702, "Dungeon Quest", "Zul'Farrak")] }), { availableLevel: 43, gain: 15 });
  const listedEliteHelm = candidateOf(sampleItem({ id: 66, name: "Listed Elite Helm", sources: [questSource(704, "Listed Elite Quest", "Tanaris")] }), { availableLevel: 43, gain: 18 });
  const questHelm = candidateOf(sampleItem({ id: 65, name: "Quest Helm", sources: [questSource(703, "Helm Quest", "Tanaris")] }), { availableLevel: 43, gain: 10 });
  const vendorHelm = candidateOf(sampleItem({ id: 67, name: "Vendor Helm", sources: [{ type: "vendor", npc: "Helm Seller", zone: "Tanaris" }] }), { availableLevel: 43, gain: 5 });
  window.FOREVER_ELITE_QUEST_IDS = [704];
  const candidates = [dropBest, eliteHelm, listedEliteHelm, dungeonHelm, questHelm, vendorHelm];
  assert.equal(quickerOption(dropBest, candidates, snapshot, character, state)?.item.name, "Quest Helm");
  character.route = { startLevel: 43, legs: [{ zone: "Stranglethorn Vale", toLevel: 45 }] };
  assert.equal(quickerOption(dropBest, candidates, snapshot, character, state)?.item.name, "Vendor Helm", "a quest off the path doesn't count");
  character.route = { startLevel: null, legs: [] };
  character.playstyle = "dungeons";
  assert.equal(quickerOption(dropBest, candidates, snapshot, character, state)?.item.name, "Dungeon Quest Helm", "outdoor quests don't count in Dungeons mode");
  character.skippedDungeons = ["Zul'Farrak"];
  assert.equal(quickerOption(dropBest, candidates, snapshot, character, state)?.item.name, "Vendor Helm", "a skipped dungeon's quest doesn't count");
});

test("while questing the quicker option takes no quest with an elite or dungeon step left, wherever it's handed in", function quickerTakesNoGroupChain() {
  const { character, snapshot, state } = resetPlanner(null, { playstyle: "questing" });
  function questLines(questId: number, zoneId: number): string[] {
    return [tocLine("Quest-" + questId + "-S", encodeBase64({ 1: "Quest " + questId, 4: 40, 5: 43, 17: zoneId })), tocLine("Quest-" + questId + "-2", encodeBase64([[10]]))];
  }
  state.questie = buildQuestieDetails(buildToc([
    tocLine("Npc-10-S", encodeBase64({ 1: "Quest Giver", 9: 440 })),
    tocLine("Npc-11-S", encodeBase64({ 1: "Desert Bandit", 9: 440 })),
    tocLine("Npc-20-S", encodeBase64({ 1: "Dungeon Boss", 9: 1176 })),
    tocLine("Object-30-S", encodeBase64({ 1: "Lost Tablet" })),
    tocLine("Item-40-S", encodeBase64({ 1: "Boss's Letter" })),
    tocLine("Item-40-2", encodeBase64([20])),
    ...questLines(711, 440), tocLine("Quest-711-10", encodeBase64([[[11], [20]]])),
    ...questLines(712, 440), tocLine("Quest-712-12", encodeBase64([713])),
    tocLine("Quest-713-S", encodeBase64({ 1: "Boss's Letter", 4: 40, 5: 43, 17: 440 })), tocLine("Quest-713-2", encodeBase64({ 3: [40] })),
    ...questLines(714, 440), tocLine("Quest-714-12", encodeBase64([715])),
    ...questLines(715, 440), tocLine("Quest-715-16", encodeBase64([725])),
    ...questLines(716, 440), tocLine("Quest-716-12", encodeBase64([717])),
    ...questLines(717, 1176), tocLine("Quest-717-10", encodeBase64({ 2: [[30]] })),
    ...questLines(718, 440), tocLine("Quest-718-12", encodeBase64([719])),
    ...questLines(719, 1176), tocLine("Quest-719-10", encodeBase64([[[11]]])),
    ...questLines(720, 440), tocLine("Quest-720-10", encodeBase64({ 3: [[41]] })), tocLine("Item-41-S", encodeBase64({ 1: "Common Scale" })), tocLine("Item-41-2", encodeBase64([11, 20]))
  ]), [], { 440: "Tanaris", 1176: "Zul'Farrak" }, [711, 712, 713, 714, 715, 716, 717, 718, 719, 720]);
  window.FOREVER_ELITE_QUEST_IDS = [715];
  forgetAllEntries();
  const dropBest = candidateOf(sampleItem({ id: 60, name: "Boss Helm" }), { availableLevel: 43, gain: 30 });
  function isQuicker(questId: number): boolean {
    const questHelm = candidateOf(sampleItem({ id: 61, name: "Quest Helm", sources: [questSource(questId, "Quest " + questId, "Tanaris")] }), { availableLevel: 43, gain: 10 });
    forgetAllEntries();
    return quickerOption(dropBest, [dropBest, questHelm], snapshot, character, state) !== null;
  }
  assert.equal(isQuicker(711), false, "one of its objectives is a dungeon's boss");
  assert.equal(isQuicker(712), false, "the step before it starts from an item a dungeon's boss drops");
  assert.equal(isQuicker(714), false, "the step before it is an elite quest");
  assert.equal(isQuicker(716), false, "an object Questie gives no place counts as being in its quest's zone");
  assert.equal(isQuicker(718), true, "a step Questie files under a dungeon is outdoors when its creatures are");
  assert.equal(isQuicker(720), true, "an item outdoor creatures drop too needs no dungeon");
  snapshot.completedQuestIds = [713, 715];
  assert.equal(isQuicker(712), true, "a step already done needs nothing");
  assert.equal(isQuicker(714), true);
  snapshot.completedQuestIds = [725];
  assert.equal(isQuicker(714), true, "a step its partner closed isn't left");
});

test("while questing a quest you only have to hand in is quicker, an elite or dungeon one too, unless that is in a dungeon", function quickerTakesReadyQuests() {
  const { character, snapshot, state } = resetPlanner(null, { playstyle: "questing" });
  state.questie = buildQuestieDetails(buildToc([
    tocLine("Npc-10-S", encodeBase64({ 1: "Quest Giver", 9: 440 })),
    tocLine("Npc-20-S", encodeBase64({ 1: "Dungeon Boss", 9: 1176 })),
    tocLine("Npc-21-S", encodeBase64({ 1: "Lost Scout" })),
    tocLine("Quest-721-S", encodeBase64({ 1: "Boss Hunt", 4: 40, 5: 43, 17: 440 })), tocLine("Quest-721-3", encodeBase64([[10]])), tocLine("Quest-721-10", encodeBase64([[[20]]])),
    tocLine("Quest-722-S", encodeBase64({ 1: "Vault Errand", 4: 40, 5: 43, 17: 1176 })), tocLine("Quest-722-3", encodeBase64([[10]])),
    tocLine("Quest-723-S", encodeBase64({ 1: "Vault Meeting", 4: 40, 5: 43, 17: 1176 })), tocLine("Quest-723-3", encodeBase64([[21]])),
    tocLine("Quest-724-S", encodeBase64({ 1: "Ogre Duel", 4: 40, 5: 43, 17: 440 })), tocLine("Quest-724-3", encodeBase64([[10]]))
  ]), [], { 440: "Tanaris", 1176: "Zul'Farrak" }, [721, 722, 723, 724]);
  window.FOREVER_ELITE_QUEST_IDS = [724];
  forgetAllEntries();
  const dropBest = candidateOf(sampleItem({ id: 60, name: "Boss Helm" }), { availableLevel: 43, gain: 30 });
  function isQuicker(questId: number, zone: string, complete: boolean): boolean {
    const questHelm = candidateOf(sampleItem({ id: 61, name: "Quest Helm", sources: [questSource(questId, "Quest " + questId, zone)] }), { availableLevel: 43, gain: 10 });
    snapshot.questLog = [{ questId: questId, complete: complete }];
    forgetAllEntries();
    return quickerOption(dropBest, [dropBest, questHelm], snapshot, character, state) !== null;
  }
  assert.deepEqual([isQuicker(721, "Tanaris", false), isQuicker(721, "Tanaris", true)], [false, true], "the dungeon's boss is dead");
  assert.deepEqual([isQuicker(722, "Zul'Farrak", false), isQuicker(722, "Zul'Farrak", true)], [false, true], "a dungeon's quest handed in outside it");
  assert.deepEqual([isQuicker(724, "Tanaris", false), isQuicker(724, "Tanaris", true)], [false, true], "an elite quest");
  assert.equal(isQuicker(723, "Zul'Farrak", true), false, "a creature Questie gives no place takes the hand-in to its quest's dungeon");
});

test("one quest reward can't fill both ring slots", function oneRewardFillsOneRing() {
  const bigRing = sampleItem({ id: 70, name: "Big Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 10 }, sources: [questSource(900, "Ring Quest", "Tanaris")] });
  const smallRing = sampleItem({ id: 71, name: "Small Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 5 }, sources: [questSource(901, "Other Quest", "Tanaris")] });
  const { snapshot, state } = resetPlanner([bigRing, smallRing]);
  const selected = selectedCharacter();
  assert.ok(selected);
  const group = pairedUpgradeOptions(slotOf("FINGER_1"), snapshot, selected, LOOKAHEAD_LEVELS, state);
  const bests = group.parts.map(function bestName(part) { return part.best.item.name; });
  assert.deepEqual(bests, ["Big Ring", "Small Ring"]);
});

test("an item you can only buy says so instead of listing chance drops and chests", function sayItemIsAuctionOnly() {
  const ring = sampleItem({ id: 7552, name: "Falcon's Hook", slot: "FINGER" });
  const { character, snapshot, state } = resetPlanner([ring]);
  const questie = questieDetails({ items: { 7552: questieItem([{ type: "world-drop", count: 144 }, { type: "object", name: "Solid Chest", zone: "Stranglethorn Vale" }]) } });
  state.questie = questie;
  assert.equal(auctionOnlyText(ring, snapshot, character), "");
  state.tsm = tsmPrices({ prices: { 7552: tsmPrice(5581, 9000, 18) } });
  forgetAllEntries();
  assert.equal(auctionOnlyText(ring, snapshot, character), "Buy it on the auction house (18 listed)");
  questie.items[7552].sources.push(questSource(900, "Ring Quest", "Stranglethorn Vale"));
  forgetAllEntries();
  assert.equal(auctionOnlyText(ring, snapshot, character), "");
});

test("a card says when even the cheapest way to get an item costs more than the character's gold", function saysGoldShort() {
  const ring = sampleItem({ id: 7552, name: "Falcon's Hook", slot: "FINGER" });
  const { character, snapshot, state } = resetPlanner([ring]);
  state.tsm = tsmPrices({ prices: { 7552: tsmPrice(5581, 9000, 18) } });
  forgetAllEntries();
  assert.equal(goldShortOf(ring, snapshot, character), null);
  snapshot.money = 8000;
  forgetAllEntries();
  assert.equal(goldShortOf(ring, snapshot, character), 8000);
  snapshot.money = 9000;
  assert.equal(goldShortOf(ring, snapshot, character), null);
  snapshot.money = 8000;
  state.questie = questieDetails({ items: { 7552: questieItem([questSource(900, "Ring Quest", "Stranglethorn Vale")]) } });
  forgetAllEntries();
  assert.equal(goldShortOf(ring, snapshot, character), null);
});

function paladinGroup(holy: number, protection: number, retribution: number, isActive: boolean): TalentGroup {
  return { is_active: isActive, specializations: [{ specialization_name: "Holy", spent_points: holy }, { specialization_name: "Protection", spent_points: protection }, { specialization_name: "Retribution", spent_points: retribution }] };
}

test("a talent group gives its top tree and every tree with at least half its points, the active group's first", function detectsCloseTrees() {
  resetPlanner([]);
  assert.deepEqual(detectTalentSpecs("Paladin", { specialization_groups: [paladinGroup(0, 11, 12, true)] }), ["paladin-retribution", "paladin-protection"]);
  assert.deepEqual(detectTalentSpecs("Paladin", { specialization_groups: [paladinGroup(0, 12, 12, true)] }), ["paladin-protection", "paladin-retribution"]);
  assert.deepEqual(detectTalentSpecs("Paladin", { specialization_groups: [paladinGroup(1, 12, 0, true)] }), ["paladin-protection"]);
  assert.deepEqual(detectTalentSpecs("Paladin", { specialization_groups: [paladinGroup(0, 0, 0, true)] }), []);
  const dual = { specialization_groups: [paladinGroup(31, 0, 11, false), paladinGroup(0, 11, 12, true)] };
  assert.deepEqual(detectTalentSpecs("Paladin", dual), ["paladin-retribution", "paladin-protection", "paladin-holy"]);
  assert.deepEqual(detectOffTalentSpecs("Paladin", dual), ["paladin-holy"]);
  assert.equal(detectTalentHit("Paladin", dual).length, 3);
  const tankOff = { specialization_groups: [paladinGroup(0, 20, 31, true), { ...paladinGroup(0, 31, 20, false), hit: { melee: 2, spell: 0 } }] };
  assert.deepEqual(detectTalentSpecs("Paladin", tankOff), ["paladin-retribution", "paladin-protection"]);
  assert.deepEqual(detectOffTalentSpecs("Paladin", tankOff), ["paladin-protection"]);
  assert.deepEqual(detectTalentHit("Paladin", tankOff), [null, { melee: 2, spell: 0 }]);
});

test("the chosen spec stays chosen as talent points move, and an old off spec choice takes the off group's spec", function keepsChosenSpec() {
  const { character, snapshot } = resetPlanner([]);
  snapshot.className = "Paladin";
  snapshot.talentSpecs = ["paladin-retribution", "paladin-protection"];
  assert.equal(activeSpec(character, snapshot), "paladin-retribution");
  character.spec = "paladin-protection";
  assert.equal(activeSpec(character, snapshot), "paladin-protection");
  snapshot.talentSpecs = ["paladin-protection", "paladin-retribution"];
  assert.equal(activeSpec(character, snapshot), "paladin-protection");
  snapshot.talentSpecs = ["paladin-retribution"];
  assert.equal(activeSpec(character, snapshot), "paladin-retribution");
  delete character.spec;
  character.gearFor = "off";
  snapshot.talentSpecs = ["paladin-retribution", "paladin-protection", "paladin-holy"];
  snapshot.offTalentSpecs = ["paladin-holy"];
  assert.equal(activeSpec(character, snapshot), "paladin-holy");
});

test("feral only gets leather armor; resto may still use cloth, and cloaks are fine for both", function feralGetsLeatherOnly() {
  const clothMask = sampleItem({ id: 80, name: "White Bandit Mask", slot: "HEAD", itemSubclass: "Cloth", stats: { AGILITY: 11, STRENGTH: 11, INTELLECT: 9 }, sources: [questSource(950, "Mask Quest", "Tanaris")] });
  const leatherCap = sampleItem({ id: 81, name: "Leather Cap", slot: "HEAD", itemSubclass: "Leather", stats: { AGILITY: 4, INTELLECT: 2 }, sources: [questSource(951, "Cap Quest", "Tanaris")] });
  const clothCloak = sampleItem({ id: 82, name: "Agile Cloak", slot: "CLOAK", itemSubclass: "Cloth", stats: { AGILITY: 5 }, sources: [questSource(952, "Cloak Quest", "Tanaris")] });
  const { character, snapshot, state } = resetPlanner([clothMask, leatherCap, clothCloak]);
  snapshot.talentSpecs = ["druid-feral-cat", "druid-restoration"];
  const head = slotOf("HEAD");
  const back = slotOf("BACK");
  function names(slot: SlotDefinition): string[] {
    return rankedCandidatesForSlot(slot, snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName);
  }
  assert.deepEqual(names(head), ["Leather Cap"]);
  assert.deepEqual(names(back), ["Agile Cloak"]);
  character.spec = "druid-restoration";
  forgetAllEntries();
  assert.equal(names(head)[0], "White Bandit Mask");
  character.spec = "druid-feral-cat";
  assert.equal(isUpgradeForAnySpec(clothMask, character, snapshot, LOOKAHEAD_LEVELS, state), true);
});

test("hunters wear mail only from level 40, and then only mail for armor slots", function huntersWearMailFromForty() {
  function quest(questId: number): ItemSource[] {
    return [questSource(questId, "Quest " + questId, "Stranglethorn Vale")];
  }
  const mailHelm = sampleItem({ id: 90, name: "Mail Helm", slot: "HEAD", itemSubclass: "Mail", requiredLevel: 35, usableLevel: 35, stats: { AGILITY: 12 }, sources: quest(960) });
  const leatherHelm = sampleItem({ id: 91, name: "Leather Helm", slot: "HEAD", itemSubclass: "Leather", requiredLevel: 36, usableLevel: 36, stats: { AGILITY: 8 }, sources: quest(961) });
  const { character, snapshot, state } = resetPlanner([mailHelm, leatherHelm]);
  snapshot.className = "Hunter";
  snapshot.talentSpecs = ["hunter-marksmanship"];
  snapshot.level = 38;
  assert.equal(itemUsableLevel(mailHelm, snapshot, state), 40);
  assert.equal(itemUsableLevel(leatherHelm, snapshot, state), 36);
  assert.equal(isLevelEstimated(mailHelm, snapshot, state), false);
  const head = slotOf("HEAD");
  function ranked(): string[] {
    forgetAllEntries();
    return rankedCandidatesForSlot(head, snapshot, character, LOOKAHEAD_LEVELS, state).map(function describe(candidate) { return candidate.item.name + "@" + candidate.availableLevel; });
  }
  assert.deepEqual(ranked(), ["Mail Helm@40", "Leather Helm@36"]);
  snapshot.level = 41;
  assert.deepEqual(ranked(), ["Mail Helm@40"]);
});

test("casters and healers keep lighter armor types; warriors get plate from 40", function castersKeepLighterArmor() {
  const intellectLeather = sampleItem({ id: 92, name: "Intellect Leather", slot: "CHEST", itemSubclass: "Leather", stats: { INTELLECT: 15, SPIRIT: 8 }, sources: [questSource(970, "Robe Quest", "Tanaris")] });
  const { snapshot, state } = resetPlanner([intellectLeather]);
  snapshot.className = "Shaman";
  snapshot.talentSpecs = ["shaman-restoration"];
  snapshot.level = 45;
  assert.equal(suitsSpec(intellectLeather, "shaman-restoration", snapshot, state), true);
  assert.equal(suitsSpec(intellectLeather, "shaman-enhancement", snapshot, state), false);
  snapshot.className = "Warrior";
  const plate = sampleItem({ id: 93, slot: "CHEST", itemSubclass: "Plate", requiredLevel: 40, usableLevel: 40 });
  const mail = sampleItem({ id: 94, slot: "CHEST", itemSubclass: "Mail", requiredLevel: 30, usableLevel: 30 });
  snapshot.level = 38;
  assert.equal(bestArmorType("Warrior", 38), "Mail");
  assert.equal(suitsSpec(mail, "warrior-arms", snapshot, state), true);
  assert.equal(suitsSpec(plate, "warrior-arms", snapshot, state), true);
  snapshot.level = 40;
  assert.equal(suitsSpec(mail, "warrior-arms", snapshot, state), false);
  assert.equal(bestArmorType("Rogue", 60), "Leather");
});

test("an assassination rogue uses daggers from 40, when Mutilate can be learned; the ranged slot and the other rogue specs keep their choice", function assassinationUsesDaggers() {
  const sword = sampleItem({ slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Sword", usableLevel: 39 });
  const laterSword = Object.assign({}, sword, { usableLevel: 40 });
  const dagger = Object.assign({}, laterSword, { itemSubclass: "Dagger" });
  const bow = Object.assign({}, laterSword, { slot: "RANGED", itemSubclass: "Bow" });
  const { snapshot, state } = resetPlanner();
  snapshot.className = "Rogue";
  snapshot.level = 39;
  assert.equal(suitsSpec(sword, "rogue-assassination", snapshot, state), true);
  assert.equal(suitsSpec(laterSword, "rogue-assassination", snapshot, state), false);
  snapshot.level = 40;
  assert.equal(suitsSpec(sword, "rogue-assassination", snapshot, state), false);
  assert.equal(suitsSpec(dagger, "rogue-assassination", snapshot, state), true);
  assert.equal(suitsSpec(bow, "rogue-assassination", snapshot, state), true);
  assert.equal(suitsSpec(sword, "rogue-combat", snapshot, state), true);
});

test("an item usable only past the look-ahead is turned down before its gain is worked out", function turnsDownLaterItemsFirst() {
  const later = sampleItem({ id: 160, usableLevel: 60, stats: {}, sources: [questSource(960, "Late Errand", "Tanaris")] });
  const { character, snapshot, state } = resetPlanner([later]);
  assert.equal(candidateVerdict(slotOf("HEAD"), later, snapshot, character, LOOKAHEAD_LEVELS, state), "beyond-look-ahead");
  snapshot.level = 60;
  assert.equal(candidateVerdict(slotOf("HEAD"), later, snapshot, character, LOOKAHEAD_LEVELS, state), "small-gain");
});

test("slots are ordered by their biggest improvement, even if it needs a level or two", function ordersSlotsByImprovement() {
  function quest(questId: number): ItemSource[] {
    return [questSource(questId, "Quest " + questId, "Stranglethorn Vale")];
  }
  const bigHelm = sampleItem({ id: 100, name: "Big Helm", slot: "HEAD", requiredLevel: 44, usableLevel: 44, stats: { AGILITY: 15 }, sources: quest(980) });
  const smallBoots = sampleItem({ id: 101, name: "Small Boots", slot: "FEET", requiredLevel: 40, usableLevel: 40, stats: { AGILITY: 9 }, sources: quest(981) });
  const { character, snapshot, state } = resetPlanner([bigHelm, smallBoots]);
  const head = upgradeOptions(slotOf("HEAD"), snapshot, character, emptyBlockList(), LOOKAHEAD_LEVELS, state);
  const feet = upgradeOptions(slotOf("FEET"), snapshot, character, emptyBlockList(), LOOKAHEAD_LEVELS, state);
  assert.ok(head);
  assert.ok(feet);
  assert.equal(head.best.availableLevel > snapshot.level, true);
  assert.deepEqual([feet, head].sort(compareUpgradeOptions).map(function slotKeyOf(options) { return options.slotDefinition.key; }), ["HEAD", "FEET"]);
});

function weaponBests(items: Item[], wornMainHand: Item, wornOffHand: Item): Record<string, string> {
  const { character, snapshot, state } = resetPlanner(items);
  snapshot.equipment.MAIN_HAND = wornMainHand;
  snapshot.equipment.OFF_HAND = wornOffHand;
  forgetAllEntries();
  const bests: Record<string, string> = {};
  for (const [slotKey, options] of Object.entries(rankEverySlot(snapshot, character, LOOKAHEAD_LEVELS, state).optionsBySlot)) {
    bests[slotKey] = options.best.item.name;
  }
  return bests;
}

test("the weapon slots suggest one style: a two-hander, or a one-hander with an off-hand, whichever gains more", function suggestsOneWeaponStyle() {
  function weapon(id: number, name: string, slot: string, subclass: string, agility: number): Item {
    return sampleItem({ id: id, name: name, slot: slot, itemClass: "Weapon", itemSubclass: subclass, stats: { AGILITY: agility }, sources: [questSource(id, "Quest " + id, "Tanaris")] });
  }
  function holdable(id: number, name: string, agility: number): Item {
    return sampleItem({ id: id, name: name, slot: "HOLDABLE", itemSubclass: "Miscellaneous", stats: { AGILITY: agility }, sources: [questSource(id, "Quest " + id, "Tanaris")] });
  }
  const wornMace = weapon(120, "Worn Mace", "WEAPON", "Mace", 10);
  const wornOrb = holdable(121, "Worn Orb", 5);
  const bigStaff = weapon(122, "Big Staff", "TWOHWEAPON", "Staff", 40);
  const smallOrb = holdable(123, "Small Orb", 8);
  assert.deepEqual(weaponBests([bigStaff, smallOrb], wornMace, wornOrb), { MAIN_HAND: "Big Staff" });
  const smallStaff = weapon(124, "Small Staff", "TWOHWEAPON", "Staff", 20);
  const goodMace = weapon(125, "Good Mace", "WEAPON", "Mace", 14);
  const goodOrb = holdable(126, "Good Orb", 15);
  assert.deepEqual(weaponBests([smallStaff, goodMace, goodOrb], wornMace, wornOrb), { MAIN_HAND: "Good Mace", OFF_HAND: "Good Orb" });
});

test("beside an off-hand suggestion the main hand's quicker pick is never a two-hander", function quickerFitsTheStyle() {
  function weapon(id: number, name: string, slot: string, subclass: string, agility: number, level: number): Item {
    return sampleItem({ id: id, name: name, slot: slot, itemClass: "Weapon", itemSubclass: subclass, requiredLevel: level, usableLevel: level, stats: { AGILITY: agility }, sources: [questSource(id, "Quest " + id, "Tanaris")] });
  }
  const goodMace = weapon(125, "Good Mace", "WEAPON", "Mace", 30, 45);
  const smallStaff = weapon(124, "Small Staff", "TWOHWEAPON", "Staff", 20, 40);
  const goodOrb = sampleItem({ id: 126, name: "Good Orb", slot: "HOLDABLE", itemSubclass: "Miscellaneous", stats: { AGILITY: 15 }, sources: [questSource(126, "Quest 126", "Tanaris")] });
  const { character, snapshot, state } = resetPlanner([goodMace, smallStaff, goodOrb]);
  snapshot.equipment.MAIN_HAND = weapon(120, "Worn Mace", "WEAPON", "Mace", 10, 1);
  snapshot.equipment.OFF_HAND = sampleItem({ id: 121, name: "Worn Orb", slot: "HOLDABLE", itemSubclass: "Miscellaneous", stats: { AGILITY: 5 } });
  forgetAllEntries();
  const options = rankEverySlot(snapshot, character, LOOKAHEAD_LEVELS, state).optionsBySlot;
  assert.equal(options.MAIN_HAND.best.item.name, "Good Mace");
  assert.equal(options.OFF_HAND.best.item.name, "Good Orb");
  assert.equal(options.MAIN_HAND.quicker, null);
});

test("upgrades under 5% of the item they replace are not suggested, however big the weapon", function hidesSmallUpgrades() {
  function quest(questId: number): ItemSource[] {
    return [questSource(questId, "Quest " + questId, "Stranglethorn Vale")];
  }
  const tinyLegs = sampleItem({ id: 110, name: "Tiny Legs", slot: "LEGS", stats: { AGILITY: 41 }, sources: quest(990) });
  const realLegs = sampleItem({ id: 111, name: "Real Legs", slot: "LEGS", stats: { AGILITY: 43 }, sources: quest(991) });
  const { character, snapshot, state } = resetPlanner([tinyLegs, realLegs]);
  snapshot.equipment.MAIN_HAND = sampleItem({ id: 112, slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Mace", stats: { STRENGTH: 1000 } });
  const legs = sampleItem({ id: 113, slot: "LEGS", stats: { AGILITY: 40 } });
  snapshot.equipment.LEGS = legs;
  const worn = itemScore(legs, characterWeights(character, snapshot), "LEGS");
  assert.equal(isWorthwhileGain(worn * 0.049, worn), false);
  assert.equal(isWorthwhileGain(worn * 0.051, worn), true);
  assert.equal(isWorthwhileGain(0.1, 0), true);
  assert.ok(0.6 / 12 < 0.05 && 12.6 - 12 < 0.6);
  assert.equal(isWorthwhileGain(12.6 - 12, 12), true, "exactly 5%, whatever the division makes of it");
  assert.equal(isWorthwhileGain(0.08, 2), false, "4%, though 0.08 rounds to 0.1");
  const names = rankedCandidatesForSlot(slotOf("LEGS"), snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName);
  assert.deepEqual(names, ["Real Legs"]);
  assert.equal(isUpgradeForAnySpec(tinyLegs, character, snapshot, LOOKAHEAD_LEVELS, state), false);
  assert.equal(isUpgradeForAnySpec(realLegs, character, snapshot, LOOKAHEAD_LEVELS, state), true);
});

test("an upgrade row shows its gain as a share of the item it replaces, and its auction price with the gold per point on hover", function showsGainShare() {
  const legs = sampleItem({ id: 114, name: "Real Legs", slot: "LEGS", stats: { AGILITY: 13 } });
  const { character, snapshot, state } = resetPlanner([legs]);
  snapshot.equipment.MAIN_HAND = sampleItem({ id: 115, slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Mace", stats: { STRENGTH: 100 } });
  const worn = sampleItem({ id: 116, slot: "LEGS", stats: { AGILITY: 10 } });
  snapshot.equipment.LEGS = worn;
  const gain = Math.round(itemScore(worn, characterWeights(character, snapshot), "LEGS") * 0.45 * 10) / 10;
  const view = gainView(candidateOf(legs, { gain: gain }), character, slotOf("LEGS"));
  assert.equal(view.share, "+45%");
  assert.equal(view.amount.startsWith("+" + gain + " "), true);
  assert.equal(slotGainBadge(candidateOf(legs, { gain: gain }), character, slotOf("LEGS")), "+45%");
  assert.equal(slotGainBadge(candidateOf(legs), character, slotOf("LEGS")), "");
  snapshot.equipment.LEGS = undefined;
  assert.equal(slotGainBadge(candidateOf(legs, { gain: gain }), character, slotOf("LEGS")), "+100%");
  state.tsm = tsmPrices({ prices: { 114: listed(50000) } });
  const prices = rowPrices(legs, null, snapshot, 10, "attack power", null);
  assert.deepEqual(prices.map(function brief(price) { return [price.label, price.copper, price.title]; }), [["AH", 50000, "About 50s per attack power"]]);
  state.tsm = tsmPrices({ prices: { 114: auction(50000) } });
  assert.deepEqual(rowPrices(legs, null, snapshot, 10, "attack power", null), [], "no price for an item nobody lists");
});

test("a small upgrade still shows when it is free in a zone on your leveling path", function showsFreeSmallUpgrade() {
  const pendant = sampleItem({ id: 120, name: "Corrupted Riverglades Pendant", slot: "NECK", itemSubclass: "Miscellaneous", requiredLevel: 36, usableLevel: 36, stats: { AGILITY: 103 }, sources: [{ type: "drop", npcId: 7, npc: "Mad Marrius", zone: "Stranglethorn Vale" }] });
  const tinyCharm = sampleItem({ id: 122, name: "Tiny Charm", slot: "NECK", itemSubclass: "Miscellaneous", requiredLevel: 36, usableLevel: 36, stats: { AGILITY: 101 }, sources: [{ type: "drop", npcId: 8, npc: "Small Rare", zone: "Stranglethorn Vale" }] });
  const { character, snapshot, state } = resetPlanner([pendant, tinyCharm]);
  snapshot.equipment.MAIN_HAND = sampleItem({ id: 121, slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Mace", stats: { STRENGTH: 300 } });
  snapshot.equipment.NECK = sampleItem({ id: 123, slot: "NECK", itemSubclass: "Miscellaneous", stats: { AGILITY: 100 } });
  const neck = slotOf("NECK");
  function candidateNames(): string[] {
    forgetAllEntries();
    return rankedCandidatesForSlot(neck, snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName);
  }
  assert.deepEqual(candidateNames(), []);
  character.route = { startLevel: 43, legs: [{ zone: "Stranglethorn Vale", toLevel: 45 }] };
  assert.deepEqual(candidateNames(), ["Corrupted Riverglades Pendant"]);
  assert.equal(isUpgradeForAnySpec(pendant, character, snapshot, LOOKAHEAD_LEVELS, state), true);
  assert.equal(isUpgradeForAnySpec(tinyCharm, character, snapshot, LOOKAHEAD_LEVELS, state), false);
  character.route = { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 48 }] };
  assert.deepEqual(candidateNames(), []);
});

test("a free upgrade on your leveling path shows as 'On your way' when the other picks aren't", function showsOnYourWay() {
  const pendant = sampleItem({ id: 130, name: "Path Pendant", slot: "NECK", itemSubclass: "Miscellaneous", requiredLevel: 36, usableLevel: 36, stats: { AGILITY: 3 }, sources: [{ type: "drop", npcId: 7, npc: "Mad Marrius", zone: "Stranglethorn Vale" }] });
  const bigPendant = sampleItem({ id: 131, name: "Big Pendant", slot: "NECK", itemSubclass: "Miscellaneous", requiredLevel: 40, usableLevel: 40, stats: { AGILITY: 20 }, sources: [] });
  const { character, snapshot, state } = resetPlanner([pendant, bigPendant]);
  state.tsm = tsmPrices({ prices: { 131: tsmPrice(50000, 50000, 3) } });
  snapshot.equipment.MAIN_HAND = sampleItem({ id: 132, slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Mace", stats: { STRENGTH: 300 } });
  character.route = { startLevel: 43, legs: [{ zone: "Stranglethorn Vale", toLevel: 45 }] };
  const neck = slotOf("NECK");
  const options = upgradeOptions(neck, snapshot, character, emptyBlockList(), LOOKAHEAD_LEVELS, state);
  assert.ok(options);
  assert.equal(options.best.item.name, "Big Pendant");
  assert.equal(options.onTheWay?.item.name, "Path Pendant");
  character.route = { startLevel: null, legs: [] };
  forgetAllEntries();
  assert.equal(upgradeOptions(neck, snapshot, character, emptyBlockList(), LOOKAHEAD_LEVELS, state)?.onTheWay, null);
});

test("a small upgrade you could buy now doesn't get the lower bar for a free drop that is further along your path than you look ahead", function lowerBarNeedsFreeSourceInReach() {
  const pendant = sampleItem({ id: 133, name: "Later Pendant", slot: "NECK", itemSubclass: "Miscellaneous", requiredLevel: 40, usableLevel: 40, stats: { AGILITY: 103 }, sources: [{ type: "drop", npcId: 8, npc: "Sand Stalker", zone: "Tanaris" }] });
  const { character, snapshot, state } = resetPlanner([pendant]);
  snapshot.equipment.NECK = sampleItem({ id: 134, name: "Worn Pendant", slot: "NECK", itemSubclass: "Miscellaneous", stats: { AGILITY: 100 } });
  state.tsm = tsmPrices({ prices: { 133: tsmPrice(50000, 50000, 3) } });
  character.route = { startLevel: 43, legs: [{ zone: "Stranglethorn Vale", toLevel: 48 }, { zone: "Tanaris", toLevel: 50 }] };
  assert.deepEqual(rankedCandidatesForSlot(slotOf("NECK"), snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName), []);
  character.route = { startLevel: 43, legs: [{ zone: "Stranglethorn Vale", toLevel: 45 }, { zone: "Tanaris", toLevel: 50 }] };
  forgetAllEntries();
  assert.deepEqual(rankedCandidatesForSlot(slotOf("NECK"), snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName), ["Later Pendant"]);
});

function questWithMaterials(questId: number, itemId: number): QuestieDetails {
  window.FOREVER_CRAFTING_ITEMS = { [itemId]: { name: "Arcane Crystal" } } as unknown as typeof window.FOREVER_CRAFTING_ITEMS;
  return buildQuestieDetails(buildToc([
    tocLine("Quest-" + questId + "-S", encodeBase64({ 1: "Quest " + questId })),
    tocLine("Quest-" + questId + "-10", encodeBase64({ 3: [[itemId, ""]] })),
    tocLine("Quest-" + questId + "-8", encodeBase64(["Bring 2 Arcane Crystals."])),
    tocLine("Item-" + itemId + "-S", encodeBase64({ 1: "Arcane Crystal" }))
  ]), [], {}, [questId]);
}

test("a quest that asks for items you buy isn't 'On your way' and needs the normal 5% bar; a free quest is", function questWithMaterialsIsntFree() {
  const pendant = sampleItem({ id: 140, name: "Quest Pendant", slot: "NECK", itemSubclass: "Miscellaneous", requiredLevel: 44, usableLevel: 44, stats: { AGILITY: 103 }, sources: [questSource(910, "Pendant Quest", "Stranglethorn Vale")] });
  const bigPendant = sampleItem({ id: 141, name: "Big Pendant", slot: "NECK", itemSubclass: "Miscellaneous", requiredLevel: 40, usableLevel: 40, stats: { AGILITY: 120 }, sources: [] });
  const { character, snapshot, state } = resetPlanner([pendant, bigPendant]);
  snapshot.equipment.NECK = sampleItem({ id: 142, slot: "NECK", itemSubclass: "Miscellaneous", stats: { AGILITY: 100 } });
  character.route = { startLevel: 43, legs: [{ zone: "Stranglethorn Vale", toLevel: 45 }] };
  state.questie = questWithMaterials(910, 5000);
  state.tsm = tsmPrices({ prices: { 141: tsmPrice(50000, 50000, 3), 5000: tsmPrice(80000, 0, 0) } });
  forgetAllEntries();
  const neck = slotOf("NECK");
  assert.deepEqual(rankedCandidatesForSlot(neck, snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName), ["Big Pendant"]);
  assert.equal(upgradeOptions(neck, snapshot, character, emptyBlockList(), LOOKAHEAD_LEVELS, state)?.onTheWay, null);
  state.tsm = tsmPrices({ prices: { 141: tsmPrice(50000, 50000, 3) } });
  forgetAllEntries();
  assert.equal(upgradeOptions(neck, snapshot, character, emptyBlockList(), LOOKAHEAD_LEVELS, state)?.onTheWay?.item.name, "Quest Pendant", "with nothing to buy the quest is free again");
});

test("a pick whose path quest asks for items you buy goes where you would buy it, not under its leg as a free reward", function placesQuestWithMaterialsToBuy() {
  const boots = sampleItem({ id: 143, name: "Listed Boots", slot: "FEET", sources: [questSource(911, "Sand Quest", "Tanaris")] });
  const { character, snapshot, state } = resetPlanner([boots], { route: { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 48 }] } });
  state.questie = questWithMaterials(911, 5001);
  state.tsm = tsmPrices({ prices: { 143: tsmPrice(30000, 30000, 4), 5001: tsmPrice(80000, 0, 0) } });
  forgetAllEntries();
  togglePick("FEET", boots);
  assert.deepEqual(planGroups(character, snapshot).map(function titleOf(group) { return group.title; }), ["Buy on the auction house"]);
  state.tsm = tsmPrices({ prices: { 143: tsmPrice(30000, 30000, 4) } });
  forgetAllEntries();
  assert.deepEqual(planGroups(character, snapshot).map(function titleOf(group) { return group.title; }), ["Tanaris (43–48)"]);
});

test("a pick only quests give goes under the quest on your path, though it asks for items you buy and another quest is listed first", function placesUnderPathQuestWithMaterials() {
  const boots = sampleItem({ id: 145, name: "Quest Boots", slot: "FEET", sources: [questSource(920, "Far Quest", "Winterspring"), questSource(913, "Sand Quest", "Tanaris")] });
  const { character, snapshot, state } = resetPlanner([boots], { route: { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 48 }] } });
  window.FOREVER_CRAFTING_ITEMS = { 5003: { name: "Arcane Crystal" } } as unknown as typeof window.FOREVER_CRAFTING_ITEMS;
  state.questie = buildQuestieDetails(buildToc([
    tocLine("Quest-920-S", encodeBase64({ 1: "Far Quest" })),
    tocLine("Quest-913-S", encodeBase64({ 1: "Sand Quest" })),
    tocLine("Quest-913-10", encodeBase64({ 3: [[5003, ""]] })),
    tocLine("Quest-913-8", encodeBase64(["Bring 2 Arcane Crystals."])),
    tocLine("Item-5003-S", encodeBase64({ 1: "Arcane Crystal" }))
  ]), [], {}, [920, 913]);
  state.tsm = tsmPrices({ prices: { 5003: tsmPrice(80000, 0, 0) } });
  forgetAllEntries();
  togglePick("FEET", boots);
  assert.deepEqual(planGroups(character, snapshot).map(function titleOf(group) { return group.title; }), ["Tanaris (43–48)"]);
});

test("without a path, a pick whose quest asks for items you buy goes where you would buy it; a free quest still goes under its zone, and so does one nothing else gives", function placesQuestWithMaterialsWithoutPath() {
  const boots = sampleItem({ id: 144, name: "Dune Boots", slot: "FEET", sources: [questSource(912, "Dune Quest", "Tanaris")] });
  const { character, snapshot, state } = resetPlanner([boots]);
  state.questie = questWithMaterials(912, 5002);
  state.tsm = tsmPrices({ prices: { 144: tsmPrice(30000, 30000, 4), 5002: tsmPrice(80000, 0, 0) } });
  forgetAllEntries();
  togglePick("FEET", boots);
  assert.deepEqual(planGroups(character, snapshot).map(function titleOf(group) { return group.title; }), ["Buy on the auction house"]);
  state.tsm = tsmPrices({ prices: { 5002: tsmPrice(80000, 0, 0) } });
  forgetAllEntries();
  assert.deepEqual(planGroups(character, snapshot).map(function titleOf(group) { return group.title; }), ["Tanaris"], "with no other way the quest still places it");
  state.tsm = tsmPrices({ prices: { 144: tsmPrice(30000, 30000, 4) } });
  forgetAllEntries();
  assert.deepEqual(planGroups(character, snapshot).map(function titleOf(group) { return group.title; }), ["Tanaris"], "with nothing to buy the quest is free again");
});

test("a drop from a rare creature is never 'On your way' and needs the normal 5% bar", function rareDropsArentOnYourWay() {
  const rarePendant = sampleItem({ id: 136, name: "Rare Pendant", slot: "NECK", itemSubclass: "Miscellaneous", requiredLevel: 44, usableLevel: 44, stats: { AGILITY: 103 }, sources: [{ type: "drop", npcId: 8, npc: "Rare Beast", zone: "Stranglethorn Vale", rank: 4 }] });
  const bigPendant = sampleItem({ id: 137, name: "Big Pendant", slot: "NECK", itemSubclass: "Miscellaneous", requiredLevel: 40, usableLevel: 40, stats: { AGILITY: 120 }, sources: [] });
  const { character, snapshot, state } = resetPlanner([rarePendant, bigPendant]);
  state.tsm = tsmPrices({ prices: { 136: tsmPrice(50000, 50000, 3), 137: tsmPrice(50000, 50000, 3) } });
  snapshot.equipment.NECK = sampleItem({ id: 138, slot: "NECK", itemSubclass: "Miscellaneous", stats: { AGILITY: 100 } });
  character.route = { startLevel: 43, legs: [{ zone: "Stranglethorn Vale", toLevel: 45 }] };
  const neck = slotOf("NECK");
  assert.deepEqual(rankedCandidatesForSlot(neck, snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName), ["Big Pendant"]);
  assert.equal(upgradeOptions(neck, snapshot, character, emptyBlockList(), LOOKAHEAD_LEVELS, state)?.onTheWay, null);
  rarePendant.stats = { AGILITY: 110 };
  forgetAllEntries();
  assert.deepEqual(rankedCandidatesForSlot(neck, snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName), ["Big Pendant", "Rare Pendant"]);
  assert.equal(upgradeOptions(neck, snapshot, character, emptyBlockList(), LOOKAHEAD_LEVELS, state)?.onTheWay, null);
  rarePendant.sources = [{ type: "drop", npcId: 8, npc: "Rare Beast", zone: "Stranglethorn Vale", rank: 1 }];
  forgetAllEntries();
  assert.equal(upgradeOptions(neck, snapshot, character, emptyBlockList(), LOOKAHEAD_LEVELS, state)?.onTheWay?.item.name, "Rare Pendant", "an elite that isn't rare is still on your way");
});

test("item and finished-quest lookups follow a new item list or quest list without a reset", function lookupsFollowInputs() {
  const { snapshot } = resetPlanner([sampleItem({ id: 150, name: "First Helm" })]);
  assert.equal(itemById(150)?.name, "First Helm");
  window.FOREVER_ITEMS = [sampleItem({ id: 150, name: "Second Helm" })];
  assert.equal(itemById(150)?.name, "Second Helm");
  snapshot.completedQuestIds = [7];
  assert.equal(completedQuests(snapshot).has(7), true);
  snapshot.completedQuestIds = [8];
  assert.equal(completedQuests(snapshot).has(7), false);
  assert.equal(completedQuests(snapshot).has(8), true);
});

test("a drop in a path zone counts as free on your path only if you can use it by one level past the zone's end", function freeOnPathNeedsTheLevel() {
  const latePendant = sampleItem({ id: 133, name: "Late Pendant", slot: "NECK", itemSubclass: "Miscellaneous", requiredLevel: 46, usableLevel: 46, stats: { AGILITY: 103 }, sources: [{ type: "drop", npcId: 7, npc: "Mad Marrius", zone: "Stranglethorn Vale" }] });
  const bigPendant = sampleItem({ id: 134, name: "Big Pendant", slot: "NECK", itemSubclass: "Miscellaneous", requiredLevel: 40, usableLevel: 40, stats: { AGILITY: 120 }, sources: [] });
  const { character, snapshot, state } = resetPlanner([latePendant, bigPendant]);
  state.questie = questieDetails({ items: {} });
  state.tsm = tsmPrices({ prices: { 133: tsmPrice(50000, 50000, 3), 134: tsmPrice(50000, 50000, 3) } });
  snapshot.equipment.NECK = sampleItem({ id: 135, slot: "NECK", itemSubclass: "Miscellaneous", stats: { AGILITY: 100 } });
  const neck = slotOf("NECK");
  character.route = { startLevel: 43, legs: [{ zone: "Stranglethorn Vale", toLevel: 44 }] };
  assert.deepEqual(rankedCandidatesForSlot(neck, snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName), ["Big Pendant"]);
  assert.equal(upgradeOptions(neck, snapshot, character, emptyBlockList(), LOOKAHEAD_LEVELS, state)?.onTheWay, null);
  assert.equal(isUpgradeForAnySpec(latePendant, character, snapshot, LOOKAHEAD_LEVELS, state), false);
  character.route = { startLevel: 43, legs: [{ zone: "Stranglethorn Vale", toLevel: 45 }] };
  forgetAllEntries();
  assert.deepEqual(rankedCandidatesForSlot(neck, snapshot, character, LOOKAHEAD_LEVELS, state).map(candidateName), ["Big Pendant", "Late Pendant"]);
  assert.equal(upgradeOptions(neck, snapshot, character, emptyBlockList(), LOOKAHEAD_LEVELS, state)?.onTheWay?.item.name, "Late Pendant");
  assert.equal(isUpgradeForAnySpec(latePendant, character, snapshot, LOOKAHEAD_LEVELS, state), true);
});

test("gear in the character's own bags counts as a free source; gear on your other characters doesn't while their save can't say it isn't bound", function ownBagsCountAsFreeSource() {
  const bagHelm = sampleItem({ id: 140, name: "Bag Helm", slot: "HEAD", stats: { AGILITY: 20 }, sources: [] });
  const altBoots = sampleItem({ id: 141, name: "Alt Boots", slot: "FEET", binding: "ON_EQUIP", stats: { AGILITY: 20 }, sources: [] });
  const boundGloves = sampleItem({ id: 142, name: "Bound Gloves", slot: "HAND", binding: "ON_ACQUIRE", stats: { AGILITY: 20 }, sources: [] });
  const allianceBelt = sampleItem({ id: 143, name: "Alliance Belt", slot: "WAIST", stats: { AGILITY: 20 }, sources: [] });
  const { character, snapshot, state } = resetPlanner([bagHelm, altBoots, boundGloves, allianceBelt]);
  snapshot.faction = "Horde";
  state.inventory = inventoryOf([
    inventoryCharacter("Test Hero", { bags: { 140: 1 } }),
    inventoryCharacter("Bank Alt", { bank: { 141: 1, 142: 1 } }),
    inventoryCharacter("Ally Twink", { faction: "Alliance", bags: { 143: 1 } })
  ]);
  function owned(item: Item): ItemSource[] {
    return sourcesForCharacter(item, snapshot, character, state).filter(isOwnedSource);
  }
  assert.equal(describeSource(owned(bagHelm)[0]), "You have it, in your bags");
  assert.deepEqual(owned(altBoots), []);
  assert.deepEqual(owned(boundGloves), []);
  assert.deepEqual(owned(allianceBelt), []);
  assert.equal(cheapestCost(bagHelm, snapshot, character, state), 0);
  const head = upgradeOptions(slotOf("HEAD"), snapshot, character, emptyBlockList(), LOOKAHEAD_LEVELS, state);
  assert.ok(head);
  assert.equal(head.best.item.name, "Bag Helm");
  assert.equal(head.best.availableLevel, 40);
});

test("gear an alt on your side holds unbound in its bags or bank counts as free, \"mail it\"; bound copies, the other faction and the mailbox don't, and your own copy wins", function altUnboundGearCounts() {
  const altBoots = sampleItem({ id: 141, name: "Alt Boots", slot: "FEET", binding: "ON_EQUIP", stats: { AGILITY: 20 }, sources: [] });
  const boundGloves = sampleItem({ id: 142, name: "Bound Gloves", slot: "HAND", stats: { AGILITY: 20 }, sources: [] });
  const allianceBelt = sampleItem({ id: 143, name: "Alliance Belt", slot: "WAIST", stats: { AGILITY: 20 }, sources: [] });
  const bagHelm = sampleItem({ id: 144, name: "Shared Helm", slot: "HEAD", stats: { AGILITY: 20 }, sources: [] });
  const { character, snapshot, state } = resetPlanner([altBoots, boundGloves, allianceBelt, bagHelm]);
  snapshot.faction = "Horde";
  state.inventory = inventoryOf([
    inventoryCharacter("Test Hero", { bags: { 144: 1 } }),
    inventoryCharacter("Bank Alt", { bank: { 141: 1, 142: 1 }, mail: { 143: 1 }, unboundGear: { bags: { 144: [PLAIN_COPY] }, bank: { 141: [PLAIN_COPY] } } }),
    inventoryCharacter("Ally Twink", { faction: "Alliance", bags: { 143: 1 }, unboundGear: { bags: { 143: [PLAIN_COPY] }, bank: {} } })
  ]);
  function owned(item: Item): ItemSource[] {
    return sourcesForCharacter(item, snapshot, character, state).filter(isOwnedSource);
  }
  assert.deepEqual(owned(altBoots).map(describeSource), ["On Bank Alt, in the bank: mail it"]);
  assert.equal(cheapestCost(altBoots, snapshot, character, state), 0);
  assert.deepEqual(owned(boundGloves), [], "a bound copy isn't saved as unbound");
  assert.deepEqual(owned(allianceBelt), [], "an alt on the other faction can't mail it");
  assert.deepEqual(owned(bagHelm).map(describeSource), ["You have it, in your bags"], "your own copy wins");
  togglePick("FEET", altBoots);
  const groups = planGroups(character, snapshot);
  assert.deepEqual(groups.map(function titleOf(group) { return group.title; }), ["You have it"]);
  assert.equal(describeSource(groups[0].entries[0].source as ItemSource), "On Bank Alt, in the bank: mail it");
});

test("one weapon you have is suggested for one hand, two of them or one you can also buy for both", function oneCopyFillsOneHand() {
  const dagger = sampleItem({ id: 145, name: "Spare Dagger", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Dagger", weapon: { damagePerSecond: 40 }, sources: [] });
  const { character, snapshot, state } = resetPlanner([dagger]);
  snapshot.faction = "Horde";
  snapshot.className = "Rogue";
  snapshot.talentSpecs = ["rogue-combat"];
  function hands(): string[] {
    return Object.keys(rankEverySlot(snapshot, character, LOOKAHEAD_LEVELS, state).optionsBySlot).sort();
  }
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 145: 1 } })]);
  assert.deepEqual(hands(), ["MAIN_HAND"]);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 145: 1 }, bank: { 145: 1 } })]);
  assert.deepEqual(hands(), ["MAIN_HAND", "OFF_HAND"]);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero"), inventoryCharacter("Bank Alt", { unboundGear: { bags: { 145: [PLAIN_COPY] }, bank: {} } })]);
  assert.deepEqual(hands(), ["MAIN_HAND"]);
  state.tsm = tsmPrices({ prices: { 145: listed(5000) } });
  assert.deepEqual(hands(), ["MAIN_HAND", "OFF_HAND"]);
});

test("the off hand gets the copy the main hand leaves, or the weapon as it's sold, and never the main hand's enchant", function sharesCopiesOverHands() {
  const dagger = sampleItem({ id: 145, name: "Spare Dagger", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Dagger", weapon: { damagePerSecond: 40 }, sources: [] });
  const { character, snapshot, state } = resetPlanner([dagger]);
  window.FOREVER_ENCHANTS = { effects: { 5: { text: "Agility +15", stats: { AGILITY: 15 } } }, recipes: {}, items: {}, fits: [] };
  snapshot.faction = "Horde";
  snapshot.className = "Rogue";
  snapshot.talentSpecs = ["rogue-combat"];
  const enchanted = { bonusIds: [], enchantId: 5 };
  function hold(copies: GearCopy[]): void {
    state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 145: copies.length }, gearCopies: { bags: { 145: copies } } })]);
  }
  function enchantsInHands(): (number | undefined)[] {
    const options = rankEverySlot(snapshot, character, LOOKAHEAD_LEVELS, state).optionsBySlot;
    return [options.MAIN_HAND.best.item.enchantId, options.OFF_HAND.best.item.enchantId];
  }
  function offHandGain(): number {
    return rankEverySlot(snapshot, character, LOOKAHEAD_LEVELS, state).optionsBySlot.OFF_HAND.best.gain;
  }
  hold([PLAIN_COPY, PLAIN_COPY]);
  const plainGain = offHandGain();
  hold([enchanted, PLAIN_COPY]);
  assert.deepEqual(enchantsInHands(), [5, undefined]);
  assert.equal(offHandGain(), plainGain);
  hold([enchanted, enchanted]);
  assert.deepEqual(enchantsInHands(), [5, 5]);
  hold([enchanted]);
  state.tsm = tsmPrices({ prices: { 145: listed(5000) } });
  assert.deepEqual(enchantsInHands(), [5, undefined], "the second one is still to buy");
  snapshot.equipment = { MAIN_HAND: sampleItem({ id: 146, name: "Old Staff", slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Staff", weapon: { damagePerSecond: 5 } }) };
  assert.deepEqual(enchantsInHands(), [5, undefined], "and instead of a two-hander too");
});

test("of two copies whose enchants suit another hand, the off hand gets the one the main hand leaves", function keepsMainHandCopy() {
  const dagger = sampleItem({ id: 145, name: "Spare Dagger", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Dagger", weapon: { damagePerSecond: 40, speed: 2 }, sources: [] });
  const { character, snapshot, state } = resetPlanner([dagger]);
  window.FOREVER_ENCHANTS = { effects: { 5: { text: "Agility +15", stats: { AGILITY: 15 } }, 6: { text: "Weapon Damage +8", weaponDamage: 8 } }, recipes: {}, items: {}, fits: [] };
  snapshot.faction = "Horde";
  snapshot.className = "Rogue";
  snapshot.talentSpecs = ["rogue-combat"];
  for (const enchantIds of [[5, 6], [6, 5]]) {
    const copies = enchantIds.map(function copyWith(enchantId): GearCopy {
      return { bonusIds: [], enchantId: enchantId };
    });
    state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 145: 2 }, gearCopies: { bags: { 145: copies } } })]);
    const options = rankEverySlot(snapshot, character, LOOKAHEAD_LEVELS, state).optionsBySlot;
    assert.deepEqual([options.MAIN_HAND.best.item.enchantId, options.OFF_HAND.best.item.enchantId], [6, 5]);
  }
});

test("a random-suffix item on an alt is scored as the suffix that copy has", function scoresAltSuffix() {
  const suffixes: RandomSuffix[] = [
    { bonusId: 12758, name: "of the Monkey", stats: { AGILITY: 13, STAMINA: 13 } },
    { bonusId: 12759, name: "of the Tiger", stats: { AGILITY: 13, STRENGTH: 13 } },
    { bonusId: 12760, name: "of the Owl", stats: { INTELLECT: 3, SPIRIT: 3 } }
  ];
  const pants = sampleItem({ id: 7431, name: "Twilight Pants", slot: "LEGS", binding: "ON_EQUIP", stats: {}, randomSuffixes: suffixes, sources: [] });
  const { character, snapshot, state } = resetPlanner([pants]);
  snapshot.faction = "Horde";
  state.inventory = inventoryOf([inventoryCharacter("Test Hero"), inventoryCharacter("Bank Alt", { bank: { 7431: 1 }, unboundGear: { bags: {}, bank: { 7431: [{ bonusIds: [12760], enchantId: 0 }] } } })]);
  const legs = upgradeOptions(slotOf("LEGS"), snapshot, character, emptyBlockList(), LOOKAHEAD_LEVELS, state);
  assert.ok(legs);
  assert.equal(legs.best.item.name, "Twilight Pants of the Owl");
});

test("a weapon of a type the character hasn't trained is marked \"Train <type> first\" on its row and in the plan; a save without trained types marks nothing", function marksUntrainedWeapons() {
  const staff = sampleItem({ id: 150, name: "Gnarled Ash Staff", slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Staff", stats: { AGILITY: 20 }, sources: [] });
  const mace = sampleItem({ id: 151, name: "Oak Mallet", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Mace", stats: { AGILITY: 20 }, sources: [] });
  const { character, snapshot } = resetPlanner([staff, mace]);
  assert.equal(weaponTrainingText(staff, snapshot), "", "a save without trained types marks nothing");
  snapshot.weaponSpells = [198];
  assert.equal(weaponTrainingText(staff, snapshot), "Train Staves first");
  assert.equal(weaponTrainingText(mace, snapshot), "", "One-Handed Maces is trained");
  assert.equal(weaponTrainingText(sampleItem({ id: 152, slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Mace" }), snapshot), "Train Two-Handed Maces first");
  togglePick("MAIN_HAND", staff);
  assert.equal(planGroups(character, snapshot)[0].entries[0].trainingNote, "Train Staves first");
});

test("a random-suffix item you have is scored as the best suffix you have, and with no saved link as its best suffix", function scoresOwnedSuffix() {
  const suffixes: RandomSuffix[] = [
    { bonusId: 12757, name: "of Fiery Wrath", stats: { INTELLECT: 3 } },
    { bonusId: 12758, name: "of the Monkey", stats: { AGILITY: 13, STAMINA: 13 } },
    { bonusId: 12759, name: "of the Tiger", stats: { AGILITY: 13, STRENGTH: 13 } }
  ];
  const pants = sampleItem({ id: 7431, name: "Twilight Pants", slot: "LEGS", stats: {}, randomSuffixes: suffixes, sources: [] });
  const { character, snapshot, state } = resetPlanner([pants]);
  snapshot.faction = "Horde";
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 7431: 2 }, gearCopies: { bags: { 7431: [{ bonusIds: [12757], enchantId: 0 }, { bonusIds: [12758], enchantId: 0 }] } } })]);
  const legs = upgradeOptions(slotOf("LEGS"), snapshot, character, emptyBlockList(), LOOKAHEAD_LEVELS, state);
  assert.ok(legs);
  assert.equal(legs.best.item.name, "Twilight Pants of the Monkey");
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 7431: 1 } })]);
  forgetAllEntries();
  const unknown = upgradeOptions(slotOf("LEGS"), snapshot, character, emptyBlockList(), LOOKAHEAD_LEVELS, state);
  assert.ok(unknown);
  assert.notEqual(unknown.best.item.name, "Twilight Pants of Fiery Wrath");
  assert.notEqual(unknown.best.item.name, "Twilight Pants");
});

test("a craft's cost counts every material at market price, even ones you have", function craftCostCountsOwnedMaterials() {
  const { snapshot, state } = resetPlanner([]);
  window.FOREVER_CRAFTING_ITEMS = {};
  snapshot.faction = "Horde";
  state.tsm = tsmPrices({ prices: { 2318: tsmPrice(100, 100, 5), 2320: tsmPrice(20, 20, 5) } });
  const craft: CraftSource = { type: "craft", profession: "Leatherworking", recipeId: 1, reagents: [{ id: 2318, quantity: 6 }, { id: 2320, quantity: 2 }] };
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 2318: 4 }, bank: { 2320: 5 } })]);
  assert.deepEqual(averageMaterialCost(craft, snapshot, state), { total: 640, missing: 0 });
});

test("a craft's materials are priced like the crafting tool: vendor thread always, no auction price for bound ones", function craftCostPricesLikeCraftingTool() {
  const { snapshot, state } = resetPlanner([]);
  window.FOREVER_CRAFTING_ITEMS = { 2320: { name: "Coarse Thread", vendorPrice: 10 }, 4000: { name: "Bound Shard", bindOnPickup: true } } as unknown as typeof window.FOREVER_CRAFTING_ITEMS;
  state.questie = questieDetails({ items: { 2320: questieItem([{ type: "vendor", npc: "Trader", friendlyTo: "AH" }]) } });
  state.tsm = tsmPrices({ prices: { 2320: tsmPrice(5, 5, 9), 4000: tsmPrice(300, 300, 2) } });
  const thread: CraftSource = { type: "craft", profession: "Tailoring", recipeId: 1, reagents: [{ id: 2320, quantity: 2 }] };
  const bound: CraftSource = { type: "craft", profession: "Tailoring", recipeId: 2, reagents: [{ id: 4000, quantity: 1 }] };
  assert.deepEqual(averageMaterialCost(thread, snapshot, state), { total: 20, missing: 0 });
  assert.deepEqual(averageMaterialCost(bound, snapshot, state), { total: 0, missing: 1 });
});

test("a craft's material that nobody lists is priced as crafted from its own materials, like the crafting tool does", function craftCostCraftsUnlistedMaterials() {
  const { snapshot, state } = resetPlanner([]);
  const recipes = window.FOREVER_RECIPES;
  window.FOREVER_CRAFTING_ITEMS = {};
  window.FOREVER_RECIPES = [{ id: 5, profession: "Tailoring", itemId: 2996, quantity: 1, reagents: [[2589, 2]] }];
  try {
    state.tsm = tsmPrices({ prices: { 2589: tsmPrice(10, 10, 50) } });
    const shirt: CraftSource = { type: "craft", profession: "Tailoring", recipeId: 6, reagents: [{ id: 2996, quantity: 3 }] };
    assert.deepEqual(averageMaterialCost(shirt, snapshot, state), { total: 60, missing: 0 });
  } finally {
    window.FOREVER_RECIPES = recipes;
  }
});

test("a craft's material costs what it sells for when making it takes a recipe with a cooldown", function craftCostSkipsCooldowns() {
  const { snapshot, state } = resetPlanner([]);
  const recipes = window.FOREVER_RECIPES;
  window.FOREVER_CRAFTING_ITEMS = {};
  window.FOREVER_RECIPES = [{ id: 5, profession: "Alchemy", itemId: 12360, quantity: 1, reagents: [[12359, 1]], cooldown: 169200 }];
  try {
    state.tsm = tsmPrices({ prices: { 12359: tsmPrice(10, 10, 50), 12360: tsmPrice(200, 200, 50) } });
    const axe: CraftSource = { type: "craft", profession: "Blacksmithing", recipeId: 6, reagents: [{ id: 12360, quantity: 2 }] };
    assert.deepEqual(averageMaterialCost(axe, snapshot, state), { total: 400, missing: 0 });
  } finally {
    window.FOREVER_RECIPES = recipes;
  }
});

test("the gear page reads Questie for the crafting tool's materials and patterns too, so a vendor material one craft down has a vendor", function gearQuestieReadsCraftingItems() {
  const robe = sampleItem({ id: 7000, name: "Silk Robe", sources: [{ type: "craft", profession: "Tailoring", recipeId: 6, reagents: [{ id: 4305, quantity: 3 }] }] });
  resetPlanner([robe]);
  const recipes = window.FOREVER_RECIPES;
  window.FOREVER_CRAFTING_ITEMS = { 4291: { name: "Silken Thread", vendorPrice: 500 }, 4305: { name: "Bolt of Silk Cloth" } } as unknown as typeof window.FOREVER_CRAFTING_ITEMS;
  window.FOREVER_RECIPES = [{ id: 5, profession: "Tailoring", itemId: 4305, quantity: 1, reagents: [[4306, 4], [4291, 1]], teachingItemId: 4350 }];
  try {
    const itemIds = gearQuestieItemIds();
    for (const itemId of [7000, 4305, 4291, 4350]) {
      assert.ok(itemIds.includes(itemId), String(itemId));
    }
  } finally {
    window.FOREVER_RECIPES = recipes;
  }
});

test("a pick is off your path when no zone on it has it, but a dungeon or the auction house still counts", function picksOffPathNeedNoZone() {
  const valeHelm = sampleItem({ id: 140, name: "Vale Helm", slot: "HEAD", stats: { AGILITY: 15 }, sources: [questSource(995, "Vale Quest", "Stranglethorn Vale")] });
  const auctionHelm = sampleItem({ id: 141, name: "Auction Helm", slot: "HEAD", stats: { AGILITY: 12 }, sources: [] });
  const dungeonHelm = sampleItem({ id: 142, name: "Troll Helm", slot: "HEAD", stats: { AGILITY: 13 }, sources: [{ type: "drop", npcId: 9, npc: "Troll Boss", zone: "Zul'Farrak" }] });
  const { character, snapshot, state } = resetPlanner([valeHelm, auctionHelm, dungeonHelm]);
  snapshot.level = 45;
  state.tsm = tsmPrices({ prices: { 141: tsmPrice(5000, 5000, 2) } });
  character.route = { startLevel: 45, legs: [{ zone: "Tanaris", toLevel: 48 }] };
  const head = slotOf("HEAD");
  const offPath = offPathCandidates(head, snapshot, character, [valeHelm, auctionHelm, dungeonHelm], state);
  assert.deepEqual(offPath.map(candidateName), ["Vale Helm"]);
  assert.equal(offPath[0].gain > 0, true);
  character.route = { startLevel: null, legs: [] };
  forgetAllEntries();
  assert.equal(isOffPath(valeHelm, snapshot, character, state), false);
});

test("items the last game scan didn't find and items that can't be had yet are left out", function leavesOutUnscannedItems() {
  const items = [sampleItem({ id: 1 }), sampleItem({ id: 2 }), sampleItem({ id: 3 })];
  const scan: ItemScan = { gameVersion: "1.60.1", gameBuild: "71139", scannedAt: "2026-12-01", notInGame: [2] };
  assert.deepEqual(itemsInGame(items, scan, undefined).map(function idOf(item) { return item.id; }), [1, 3]);
  assert.deepEqual(itemsInGame(items, scan, [3]).map(function idOf(item) { return item.id; }), [1]);
  assert.deepEqual(itemsInGame(items, undefined, [3]).map(function idOf(item) { return item.id; }), [1, 2]);
  assert.equal(itemsInGame(items, undefined, undefined).length, 3);
});

test("a vendor of your own side never drops its goods, but the other side can kill it", function ownSideDropsNothing() {
  const maul = sampleItem({ id: 19323, name: "Quartermaster's Maul", slot: "TWOHWEAPON", vendorPrice: 500 });
  const { character, snapshot, state } = resetPlanner([maul]);
  const quartermaster = { npcId: 13218, npc: "Grunnda Wolfheart", zone: "Alterac Valley", friendlyTo: "H" };
  state.questie = questieDetails({ items: { 19323: questieItem([Object.assign({ type: "vendor" as const }, quartermaster), Object.assign({ type: "drop" as const }, quartermaster)]) } });
  snapshot.factionType = "HORDE";
  assert.deepEqual(sourcesForCharacter(maul, snapshot, character, state).map(sourceType), ["vendor"]);
  snapshot.factionType = "ALLIANCE";
  forgetAllEntries();
  assert.deepEqual(sourcesForCharacter(maul, snapshot, character, state).map(sourceType), ["drop"]);
});

test("an item's sources follow a new inventory without clearing anything", function sourcesFollowInventory() {
  const helm = sampleItem({ id: 150, name: "Kept Helm", slot: "HEAD", sources: [] });
  const { character, snapshot, state } = resetPlanner([helm]);
  snapshot.faction = "Horde";
  state.inventory = null;
  assert.equal(sourcesForCharacter(helm, snapshot, character, state).some(isOwnedSource), false);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { bags: { 150: 1 } })]);
  assert.equal(sourcesForCharacter(helm, snapshot, character, state).some(isOwnedSource), true);
});

test("a pick that only drops in a dungeon you skipped is marked in the plan", function marksSkippedDungeonPick() {
  const ring = sampleItem({ id: 160, name: "Jeweled Ring", slot: "FINGER", itemSubclass: "Miscellaneous", stats: { AGILITY: 6 } });
  const { character, snapshot, state } = resetPlanner([ring]);
  state.questie = questieDetails({ items: { 160: questieItem([{ type: "drop", npcId: 1763, npc: "Gilnid", zone: "The Deadmines" }]) } });
  const finger = slotOf("FINGER_1");
  assert.deepEqual(offPathCandidates(finger, snapshot, character, [ring], state), []);
  character.skippedDungeons = ["The Deadmines"];
  assert.equal(offPathCandidates(finger, snapshot, character, [ring], state)[0].item.name, "Jeweled Ring");
  assert.equal(offPathText(ring, snapshot, character), "Only from The Deadmines, which you skipped");
});

test("a pick with no way left to get it, like a finished quest's bound reward, is marked in the plan", function marksPickWithoutSource() {
  const helm = sampleItem({ id: 165, name: "Quest Helm", slot: "HEAD", binding: "ON_ACQUIRE", stats: { AGILITY: 15 }, sources: [questSource(996, "Helm Quest", "Tanaris")] });
  const { character, snapshot, state } = resetPlanner([helm]);
  const head = slotOf("HEAD");
  assert.deepEqual(offPathCandidates(head, snapshot, character, [helm], state), []);
  snapshot.completedQuestIds = [996];
  forgetAllEntries();
  assert.equal(reachProblem(helm, snapshot, character, state), null, "without Questie nobody knows what else gives it");
  state.questie = questieDetails({});
  assert.deepEqual(reachProblem(helm, snapshot, character, state), { kind: "no-source" });
  assert.deepEqual(offPathCandidates(head, snapshot, character, [helm], state).map(candidateName), ["Quest Helm"]);
  assert.equal(offPathText(helm, snapshot, character), "No longer obtainable");
});

function tailoringCraft(): CraftSource {
  return { type: "craft", recipeId: 3001, profession: "Tailoring", recipe: "Stitched Cap", reagents: [] };
}

test("a bind-on-pickup craft counts only for a character with its profession, and a pick of one says which", function countsBoundCraftsForCrafters() {
  const cap = sampleItem({ id: 171, name: "Stitched Cap", slot: "HEAD", binding: "ON_ACQUIRE", stats: { AGILITY: 15 }, sources: [tailoringCraft()] });
  const { character, snapshot, state } = resetPlanner([cap]);
  useRecipes([trainerRecipe(3001, "Tailoring")]);
  assert.deepEqual(obtainableSources(cap, snapshot, character, state), []);
  assert.equal(hasKnownSource(cap, snapshot, character, state), false);
  assert.deepEqual(reachProblem(cap, snapshot, character, state), { kind: "profession", profession: "Tailoring", level: 0 });
  assert.deepEqual(offPathCandidates(slotOf("HEAD"), snapshot, character, [cap], state).map(candidateName), ["Stitched Cap"]);
  assert.equal(offPathText(cap, snapshot, character), "Needs Tailoring");
  snapshot.professions = [{ name: "Tailoring", skillPoints: 1 }];
  forgetAllEntries();
  assert.deepEqual(obtainableSources(cap, snapshot, character, state).map(sourceType), ["craft"]);
  assert.equal(reachProblem(cap, snapshot, character, state), null);
});

test("a bind-on-equip craft counts for every character, since someone else can make it", function countsTradableCraftsForEveryone() {
  const cap = sampleItem({ id: 172, name: "Stitched Cap", slot: "HEAD", binding: "ON_EQUIP", stats: { AGILITY: 15 }, sources: [tailoringCraft()] });
  const { character, snapshot, state } = resetPlanner([cap]);
  useRecipes([trainerRecipe(3001, "Tailoring")]);
  assert.deepEqual(obtainableSources(cap, snapshot, character, state).map(sourceType), ["craft"]);
});

test("a quest Forever replaced gives nothing, with or without QuestieDB", function leavesOutReplacedQuests() {
  const [replacedId] = window.GAME_RULES.replacedQuestIds;
  const wraps = sampleItem({ id: 173, name: "Old Wraps", slot: "WRIST", stats: { AGILITY: 15 }, sources: [questSource(replacedId, "Old Trade", "Orgrimmar")] });
  const { character, snapshot, state } = resetPlanner([wraps]);
  assert.deepEqual(sourcesForCharacter(wraps, snapshot, character, state), []);
  const quest = questQuest({ id: replacedId, name: "Old Trade", zone: "Orgrimmar" });
  state.questie = questieDetails({ items: { 173: questieItem([], { quests: [quest] }) }, quests: { [replacedId]: quest } });
  assert.deepEqual(sourcesForCharacter(wraps, snapshot, character, state), []);
});

test("whether a quest can be taken is worked out again for a new snapshot", function followsANewSnapshot() {
  const { snapshot } = resetPlanner([]);
  const questie = questieDetails({ items: {} });
  const quest = questQuest({ id: 910, exclusiveTo: [911] });
  assert.equal(canTakeQuest(quest, snapshot, questie), true);
  const lockedOut = Object.assign({}, snapshot, { completedQuestIds: [911] });
  assert.equal(canTakeQuest(quest, lockedOut, questie), false);
  assert.equal(canTakeQuest(quest, snapshot, questie), true);
});

test("a quest's race mask is read the way QuestieDB writes it, Forever's Skyborne races included, and an unknown race or a save without one isn't filtered", function readsRaceMasks() {
  const hordeWithSkyborne = 2 + 16 + 32 + 128 + 8589934592;
  assert.equal(allowsRace(hordeWithSkyborne, 5), true);
  assert.equal(allowsRace(hordeWithSkyborne, 96), true);
  assert.equal(allowsRace(hordeWithSkyborne, 95), false);
  assert.equal(allowsRace(hordeWithSkyborne, 1), false);
  assert.equal(allowsRace(32, 6), true);
  assert.equal(allowsRace(32, 2), false);
  assert.equal(allowsRace(0, 2), true);
  assert.equal(allowsRace(32, 99), true);
  assert.equal(allowsRace(32, undefined), true);
});

test("a quest reward counts only for a race the quest allows", function countsQuestsForTheRace() {
  const cloak = sampleItem({ id: 174, name: "Tauren Cloak", slot: "BACK", binding: "ON_ACQUIRE", stats: { STAMINA: 9 } });
  const { character, snapshot, state } = resetPlanner([cloak]);
  state.questie = questieDetails({ items: { 174: questieItem([], { quests: [questQuest({ id: 920, races: 32 })] }) } });
  forgetAllEntries();
  assert.deepEqual(obtainableSources(cloak, snapshot, character, state).map(sourceType), ["quest"]);
  snapshot.raceId = 2;
  forgetAllEntries();
  assert.deepEqual(obtainableSources(cloak, snapshot, character, state).map(sourceType), []);
  snapshot.raceId = 6;
  forgetAllEntries();
  assert.deepEqual(obtainableSources(cloak, snapshot, character, state).map(sourceType), ["quest"]);
});

test("a quest reward counts only when the character can take the quest: not locked out, with the profession skill and the reputation within one standing", function countsQuestsTheCharacterCanTake() {
  const helm = sampleItem({ id: 173, name: "Gated Helm", slot: "HEAD", binding: "ON_ACQUIRE", stats: { AGILITY: 15 } });
  const { character, snapshot, state } = resetPlanner([helm]);
  function rewardSources(quest: QuestieQuest): string[] {
    state.questie = questieDetails({ items: { 173: questieItem([], { quests: [quest] }) } });
    forgetAllEntries();
    return obtainableSources(helm, snapshot, character, state).map(sourceType);
  }
  assert.deepEqual(rewardSources(questQuest({ id: 900 })), ["quest"]);
  assert.deepEqual(rewardSources(questQuest({ id: 900, exclusiveTo: [901] })), ["quest"]);
  snapshot.completedQuestIds = [901];
  assert.deepEqual(rewardSources(questQuest({ id: 900, exclusiveTo: [901] })), []);
  const tailoring = questQuest({ id: 902, requiredSkill: { profession: "Tailoring", level: 230 } });
  assert.deepEqual(rewardSources(tailoring), []);
  snapshot.professions = [{ name: "Tailoring", skillPoints: 200 }];
  assert.deepEqual(rewardSources(tailoring), []);
  snapshot.professions = [{ name: "Tailoring", skillPoints: 230 }];
  assert.deepEqual(rewardSources(tailoring), ["quest"]);
  const honored = questQuest({ id: 903, requiredReputation: { factionId: 87, tier: 5 } });
  snapshot.reputations = { 87: 3 };
  assert.deepEqual(rewardSources(honored), []);
  snapshot.reputations = { 87: 4 };
  assert.deepEqual(rewardSources(honored), ["quest"]);
});

test("a quest the item data lists counts only when Questie says the character can take it, and a pick of its reward says what it needs", function checksListedQuests() {
  const helm = sampleItem({ id: 174, name: "Gated Helm", slot: "HEAD", binding: "ON_ACQUIRE", stats: { AGILITY: 15 }, sources: [questSource(904, "Revered Quest", "Tanaris")] });
  const { character, snapshot, state } = resetPlanner([helm]);
  window.FOREVER_REPUTATIONS = { "Bloodsail Buccaneers": { id: 87, side: null } };
  state.questie = questieDetails({ quests: { 904: questQuest({ id: 904, requiredReputation: { factionId: 87, tier: 6 } }) } });
  forgetAllEntries();
  assert.deepEqual(sourcesForCharacter(helm, snapshot, character, state), []);
  assert.deepEqual(reachProblem(helm, snapshot, character, state), { kind: "source-reputation", factionId: 87, tier: 6 });
  assert.equal(offPathText(helm, snapshot, character), "Requires Bloodsail Buccaneers - Revered (you're Neutral)");
  window.FOREVER_REPUTATIONS = undefined;
  assert.equal(offPathText(helm, snapshot, character), "Requires Revered reputation (you're Neutral)");
  snapshot.reputations = { 87: 5 };
  forgetAllEntries();
  assert.deepEqual(sourcesForCharacter(helm, snapshot, character, state).map(sourceType), ["quest"]);
});

test("a quest the item data lists counts only when QuestieDB knows it or it's in the quest log, and without QuestieDB it still counts", function needsQuestieToKnowListedQuests() {
  const ring = sampleItem({ id: 176, name: "Thimble", slot: "FINGER", itemSubclass: "Miscellaneous", binding: "ON_ACQUIRE", requiredLevel: 1, usableLevel: 1, stats: { STAMINA: 8 }, sources: [questSource(907, "Unseen Quest", "Mulgore")] });
  const { character, snapshot, state } = resetPlanner([ring]);
  assert.deepEqual(sourcesForCharacter(ring, snapshot, character, state).map(sourceType), ["quest"]);
  state.questie = questieDetails({});
  forgetAllEntries();
  assert.deepEqual(sourcesForCharacter(ring, snapshot, character, state), []);
  snapshot.questLog = [{ questId: 907, complete: false }];
  forgetAllEntries();
  assert.deepEqual(sourcesForCharacter(ring, snapshot, character, state).map(sourceType), ["quest"]);
  snapshot.questLog = [];
  state.questie = questieDetails({ quests: { 907: questQuest({ id: 907, questLevel: 0, requiredLevel: 0 }) } });
  forgetAllEntries();
  assert.deepEqual(sourcesForCharacter(ring, snapshot, character, state).map(sourceType), ["quest"]);
});

test("a pick of a quest reward that needs more profession skill says which skill, and one locked out for good is gone", function namesQuestSkillNeeds() {
  const helm = sampleItem({ id: 175, name: "Gated Helm", slot: "HEAD", binding: "ON_ACQUIRE", stats: { AGILITY: 15 } });
  const { character, snapshot, state } = resetPlanner([helm]);
  state.questie = questieDetails({ items: { 175: questieItem([], { quests: [questQuest({ id: 905, requiredSkill: { profession: "Tailoring", level: 230 }, exclusiveTo: [906] })] }) } });
  snapshot.professions = [{ name: "Tailoring", skillPoints: 200 }];
  forgetAllEntries();
  assert.deepEqual(reachProblem(helm, snapshot, character, state), { kind: "profession", profession: "Tailoring", level: 230 });
  assert.equal(offPathText(helm, snapshot, character), "Needs Tailoring 230");
  snapshot.completedQuestIds = [906];
  forgetAllEntries();
  assert.equal(offPathText(helm, snapshot, character), "No longer obtainable");
});

function chainHelmQuestie(lines: string[]): QuestieDetails {
  const toc = buildToc([
    tocLine("Quest-910-S", encodeBase64({ 1: "Through Force", 5: 40, 17: 17 })),
    tocLine("Quest-910-16", encodeBase64([911])),
    tocLine("Quest-911-S", encodeBase64({ 1: "Through Stealth", 5: 40, 17: 17 })),
    tocLine("Quest-911-16", encodeBase64([910])),
    tocLine("Quest-912-S", encodeBase64({ 1: "After Force", 5: 42, 17: 17 })),
    tocLine("Item-176-S", encodeBase64({ 1: "Chain Helm" })),
    tocLine("Item-176-6", encodeBase64([912]))
  ].concat(lines));
  return buildQuestieDetails(toc, [176], { 17: "The Barrens" }, [910, 911, 912]);
}

test("a quest's ways in follow Questie: a needed quest whose either-or partner is done counts as done, an either-or step that is locked out closes it", function followsQuestieWaysIn() {
  const helm = sampleItem({ id: 176, name: "Chain Helm", slot: "HEAD", binding: "ON_ACQUIRE", stats: { AGILITY: 15 } });
  const { character, snapshot, state } = resetPlanner([helm]);
  snapshot.completedQuestIds = [911];
  state.questie = chainHelmQuestie([tocLine("Quest-912-12", encodeBase64([910]))]);
  forgetAllEntries();
  assert.deepEqual(obtainableSources(helm, snapshot, character, state).map(sourceType), ["quest"]);
  state.questie = chainHelmQuestie([tocLine("Quest-912-13", encodeBase64([910]))]);
  forgetAllEntries();
  assert.deepEqual(obtainableSources(helm, snapshot, character, state), []);
  assert.equal(offPathText(helm, snapshot, character), "No longer obtainable");
});

test("a needed quest split into class versions counts through the character's own version", function followsOwnClassVersion() {
  const helm = sampleItem({ id: 176, name: "Chain Helm", slot: "HEAD", binding: "ON_ACQUIRE", stats: { AGILITY: 15 } });
  const { character, snapshot, state } = resetPlanner([helm]);
  state.questie = chainHelmQuestie([
    tocLine("Quest-910-S", encodeBase64({ 1: "Warrior Version", 5: 40, 7: 1, 17: 17 })),
    tocLine("Quest-911-S", encodeBase64({ 1: "Druid Version", 5: 40, 7: 1024, 17: 17 })),
    tocLine("Quest-912-12", encodeBase64([910]))
  ]);
  forgetAllEntries();
  assert.deepEqual(obtainableSources(helm, snapshot, character, state).map(sourceType), ["quest"]);
});

test("a quest whose way in needs a profession skill gives nothing yet, and a pick of its reward says which skill", function checksWaysInForNeeds() {
  const helm = sampleItem({ id: 176, name: "Chain Helm", slot: "HEAD", binding: "ON_ACQUIRE", stats: { AGILITY: 15 } });
  const { character, snapshot, state } = resetPlanner([helm]);
  state.questie = chainHelmQuestie([tocLine("Quest-912-13", encodeBase64([910])), tocLine("Quest-910-18", encodeBase64([197, 230]))]);
  forgetAllEntries();
  assert.deepEqual(obtainableSources(helm, snapshot, character, state), []);
  assert.equal(offPathText(helm, snapshot, character), "Needs Tailoring 230");
  snapshot.professions = [{ name: "Tailoring", skillPoints: 230 }];
  forgetAllEntries();
  assert.deepEqual(obtainableSources(helm, snapshot, character, state).map(sourceType), ["quest"]);
});

test("a pick whose only quest is the other faction's is gone, whatever that quest needs", function ignoresOtherFactionQuestNeeds() {
  const helm = sampleItem({ id: 177, name: "Faction Helm", slot: "HEAD", binding: "ON_ACQUIRE", stats: { AGILITY: 15 }, sources: [Object.assign(questSource(913, "Alliance Quest", "Tanaris"), { faction: "ALLIANCE" })] });
  const { character, snapshot, state } = resetPlanner([helm]);
  state.questie = questieDetails({ quests: { 913: questQuest({ id: 913, requiredReputation: { factionId: 72, tier: 5 } }) } });
  forgetAllEntries();
  assert.equal(offPathText(helm, snapshot, character), "No longer obtainable");
});

test("a pick that can be sold on the auction house is never marked as gone, listed today or not, and whatever the gold limit", function keepsAuctionPicksUnmarked() {
  const helm = sampleItem({ id: 166, name: "Traded Helm", slot: "HEAD", binding: "ON_EQUIP", stats: { AGILITY: 15 } });
  const { character, snapshot, state } = resetPlanner([helm]);
  assert.equal(reachProblem(helm, snapshot, character, state), null);
  state.tsm = tsmPrices({ prices: { 166: tsmPrice(50000, 50000, 3) } });
  character.maxGoldPerUpgrade = 1;
  forgetAllEntries();
  assert.equal(reachProblem(helm, snapshot, character, state), null);
});

test("a card only offers to skip a dungeon when skipping would change something", function offersSkipOnlyWhenItMatters() {
  const ring = sampleItem({ id: 170, name: "Jeweled Ring", slot: "FINGER", itemSubclass: "Miscellaneous", binding: "", stats: { AGILITY: 6 } });
  const { character, snapshot, state } = resetPlanner([ring]);
  snapshot.faction = "Horde";
  state.questie = questieDetails({ items: { 170: questieItem([{ type: "drop", npcId: 1763, npc: "Gilnid", zone: "The Deadmines" }]) } });
  assert.deepEqual(skippableDungeons(ring, snapshot, character, state), ["The Deadmines"]);
  state.inventory = inventoryOf([inventoryCharacter("Test Hero", { ruleset: snapshot.ruleset, bank: { 170: 1 } })]);
  assert.deepEqual(skippableDungeons(ring, snapshot, character, state), []);
  assert.deepEqual(unskippedSources(ring, snapshot, character, state).map(sourceType), ["owned", "drop"]);
  character.skippedDungeons = ["The Deadmines"];
  assert.deepEqual(unskippedSources(ring, snapshot, character, state).map(sourceType), ["owned"]);
  state.inventory = null;
  assert.deepEqual(skippableDungeons(ring, snapshot, character, state), []);
});

test("a weapon's chance-on-hit damage counts as its damage per second, and a stat proc as its average stat", function countsWeaponProcs() {
  const sword = sampleItem({ id: 180, name: "Proc Sword", slot: "WEAPONMAINHAND", itemClass: "Weapon", itemSubclass: "Sword", weapon: { minimumDamage: 10, maximumDamage: 20, speed: 2, damagePerSecond: 7.5 }, effects: ["Chance on hit: Fireball", "Chance on hit: Might", "Use: Shiny"] });
  resetPlanner([sword]);
  const weights = { MAIN_HAND_DPS: 10, STRENGTH: 2 };
  const plain = itemScore(sword, weights, "MAIN_HAND");
  window.FOREVER_ITEM_EFFECTS = { 180: {
    "Chance on hit: Fireball": { ppm: 1, damage: 120 },
    "Chance on hit: Might": { ppm: 1.5, buffs: [{ stat: "STRENGTH", amount: 200, seconds: 12 }] }
  } };
  assert.equal(itemScore(sword, weights, "MAIN_HAND"), Math.round((plain + 2 * 10 + 51.8 * 2) * 10) / 10);
  const noMainHand: Swing = { seconds: 0, averageHit: 0 };
  assert.equal(effectNote(sword, "Chance on hit: Fireball", noMainHand), " — counted as +2 damage per second (120 damage, about once a minute)");
  assert.equal(effectNote(sword, "Chance on hit: Might", noMainHand), " — counted as +51.8 " + statLabel("STRENGTH") + " (200 " + statLabel("STRENGTH") + " for 12 sec, about 1.5 times a minute)");
  assert.equal(effectNote(sword, "Use: Shiny", noMainHand), " — not counted");
  window.FOREVER_ITEM_EFFECTS = {};
});

test("a proc on armor goes off on your main hand's hits, slowed by its internal cooldown", function countsArmorProcs() {
  const gloves = sampleItem({ id: 181, name: "Proc Gloves", slot: "HAND", effects: ["Chance on hit: Smite", "Chance on hit: Extra Swing"] });
  resetPlanner([gloves]);
  window.FOREVER_ITEM_EFFECTS = { 181: {
    "Chance on hit: Smite": { perHit: 0.15, icdSeconds: 20, damage: 50 },
    "Chance on hit: Extra Swing": { perHit: 0.05, weaponHits: 1 }
  } };
  const unarmed = { MAIN_HAND_DPS: 10, AGILITY: 1 };
  const armed = { MAIN_HAND_DPS: 10, AGILITY: 1, SWING_SECONDS: 2.5, SWING_AVERAGE_HIT: 100 };
  const plain = itemScore(gloves, unarmed, "HAND");
  assert.equal(itemScore(gloves, unarmed, "HAND"), plain);
  assert.equal(itemScore(gloves, armed, "HAND"), Math.round((plain + (1.4 + 2) * 10) * 10) / 10);
  assert.equal(effectNote(gloves, "Chance on hit: Smite", { seconds: 2.5, averageHit: 100 }), " — counted as +1.4 damage per second (50 damage, about 1.6 times a minute)");
  window.FOREVER_ITEM_EFFECTS = {};
});

test("at level 60 attack and casting speed count as haste rating, 10 rating per 1%, for the specs that use that speed", function countsSpeedAsHaste() {
  const kissText = "Use: Increases your attack speed by 20% for 15 sec. (2 Min Cooldown)";
  const gemText = "Use: Quickens the mind, increasing the Mage's casting speed by 33% for 20 sec. (5 Min Cooldown)";
  const kiss = sampleItem({ id: 183, name: "Kiss of the Spider", slot: "TRINKET", effects: [kissText] });
  const gem = sampleItem({ id: 184, name: "Mind Quickening Gem", slot: "TRINKET", effects: [gemText] });
  const { character, snapshot } = resetPlanner([kiss, gem]);
  snapshot.level = 60;
  window.FOREVER_ITEM_EFFECTS = {
    183: { [kissText]: { everySeconds: 120, buffs: [{ stat: "ATTACK_SPEED_PERCENT", amount: 20, seconds: 15 }] } },
    184: { [gemText]: { everySeconds: 300, buffs: [{ stat: "CASTING_SPEED_PERCENT", amount: 33, seconds: 20 }] } }
  };
  const catHaste = window.GAME_RULES.specPresets["feral-cat"].weights.HASTE_RATING;
  const cat = weightsForSpec(character, snapshot, "druid-feral-cat");
  assert.equal(cat.ATTACK_SPEED_PERCENT, catHaste * 10);
  assert.equal(cat.MELEE_SPEED_PERCENT, catHaste * 10);
  assert.equal(cat.CASTING_SPEED_PERCENT, undefined);
  assert.ok(Math.abs(itemScore(kiss, cat, "TRINKET_1") - 2.5 * catHaste * 10) < 0.06);
  assert.equal(itemScore(gem, cat, "TRINKET_1"), 0);
  const hunter = weightsForSpec(character, snapshot, "hunter-marksmanship");
  assert.equal(hunter.RANGED_SPEED_PERCENT, window.GAME_RULES.specPresets["hunter-marksmanship"].weights.HASTE_RATING * 10);
  assert.equal(hunter.MELEE_SPEED_PERCENT, undefined);
  const mage = weightsForSpec(character, snapshot, "mage-fire");
  const mageHaste = window.GAME_RULES.specPresets["mage-fire"].weights.HASTE_RATING;
  assert.ok(Math.abs(itemScore(gem, mage, "TRINKET_1") - 2.2 * mageHaste * 10) < 0.06);
  assert.equal(itemScore(kiss, mage, "TRINKET_1"), 0);
  assert.equal(effectNote(kiss, kissText, { seconds: 0, averageHit: 0 }), " — counted as +2.5% Attack speed (20% Attack speed for 15 sec, every 2 min)");
  assert.equal(effectNote(gem, gemText, { seconds: 0, averageHit: 0 }), " — counted as +2.2% Casting speed (33% Casting speed for 20 sec, every 5 min)");
  window.FOREVER_ITEM_EFFECTS = {};
});

test("at 30 ratings and speed count a quarter and spell penetration half of what they do at 60, and stats without crit the same", function countsStatsByLevel() {
  const { character, snapshot } = resetPlanner(null, { playstyle: "dungeons" });
  for (const specKey of Object.keys(window.GAME_RULES.specs)) {
    const { weights: preset, speed } = specPreset(specKey);
    snapshot.talentSpecs = [specKey];
    let critStat = "AGILITY";
    if (speed === "spells") {
      critStat = "INTELLECT";
    }
    snapshot.level = 60;
    const atSixty = weightsForSpec(character, snapshot, specKey);
    snapshot.level = 30;
    const atThirty = weightsForSpec(character, snapshot, specKey);
    for (const statKey of Object.keys(preset)) {
      let share = 1;
      if (statKey.endsWith("_RATING")) {
        share = 0.25;
      } else if (statKey === "SPELL_PENETRATION") {
        share = 0.5;
      }
      assert.equal(atSixty[statKey], preset[statKey], specKey + " " + statKey);
      if (statKey !== critStat) {
        assert.equal(atThirty[statKey], preset[statKey] * share, specKey + " " + statKey);
      }
    }
    for (const statKey of ["RANGED_HIT_RATING", "ATTACK_SPEED_PERCENT", "MELEE_SPEED_PERCENT", "RANGED_SPEED_PERCENT", "CASTING_SPEED_PERCENT"]) {
      assert.equal(atThirty[statKey] || 0, (atSixty[statKey] || 0) / 4, specKey + " " + statKey);
    }
  }
});

test("1% hit is worth less than 7 Intellect to a level 34 mage, and more to a level 60 one", function weighsHitByLevel() {
  const hitGloves = sampleItem({ id: 72, slot: "HAND", stats: { HIT_RATING: 10 } });
  const cleverGloves = sampleItem({ id: 73, slot: "HAND", stats: { INTELLECT: 7 } });
  function prefersHit(level: number): boolean {
    const weights = specWeights("Mage", "mage-arcane", level, { Arcane: 25 });
    return itemScore(hitGloves, weights, "HANDS") > itemScore(cleverGloves, weights, "HANDS");
  }
  assert.equal(prefersHit(34), false);
  assert.equal(prefersHit(60), true);
});

test("a trinket's Use: buff counts as its share of the cooldown", function countsUseBuffShare() {
  const useText = "Use: Increases attack power by 280 for 20 sec. (2 Min Cooldown)";
  const trinket = sampleItem({ id: 182, name: "Earthy Stone", slot: "TRINKET", effects: [useText] });
  resetPlanner([trinket]);
  window.FOREVER_ITEM_EFFECTS = { 182: { [useText]: { everySeconds: 120, buffs: [{ stat: "ATTACK_POWER", amount: 280, seconds: 20 }] } } };
  assert.equal(itemScore(trinket, { ATTACK_POWER: 1 }, "TRINKET_1"), 46.7);
  assert.equal(effectNote(trinket, useText, { seconds: 0, averageHit: 0 }), " — counted as +46.7 " + statLabel("ATTACK_POWER") + " (280 " + statLabel("ATTACK_POWER") + " for 20 sec, every 2 min)");
  window.FOREVER_ITEM_EFFECTS = {};
});

test("at level 60 the finished path drops away, so quest rewards in every zone count again", function levelSixtyCountsEveryZone() {
  const ring = sampleItem({ id: 180, slot: "FINGER", itemSubclass: "Miscellaneous", requiredLevel: 58, usableLevel: 58, stats: { AGILITY: 10 }, sources: [questSource(900, "Winter Quest", "Winterspring")] });
  const { character, snapshot, state } = resetPlanner([ring]);
  snapshot.level = 60;
  character.route = { startLevel: 55, legs: [{ zone: "Felwood", toLevel: 60 }] };
  assert.equal(isOffPath(ring, snapshot, character, state), true);
  dropFinishedZones(character, snapshot);
  assert.equal(isRouteActive(character), false);
  assert.equal(isOffPath(ring, snapshot, character, state), false);
});

test("a zone stays on the path while its rewards count, so a reward usable a level past its end doesn't turn red while you turn it in", function keepsZoneWhileRewardsCount() {
  const helm = sampleItem({ id: 181, usableLevel: 46, stats: { AGILITY: 10 }, sources: [questSource(901, "Last Errand", "Tanaris")] });
  const { character, snapshot, state } = resetPlanner([helm]);
  character.route = { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 45 }, { zone: "Feralas", toLevel: 48 }] };
  snapshot.level = 46;
  dropFinishedZones(character, snapshot);
  assert.equal(isOffPath(helm, snapshot, character, state), false);
  snapshot.level = 47;
  dropFinishedZones(character, snapshot);
  assert.equal(isOffPath(helm, snapshot, character, state), true);
});

test("a quest counts as elite as soon as the elite list changes, without resetting the caches", function eliteListFollowed() {
  const chest = sampleItem({ id: 43, slot: "CHEST", usableLevel: 40, sources: [questSource(794, "Elite Errand", "Badlands")] });
  const { character, snapshot, state } = resetPlanner([chest]);
  assert.equal(obtainableSources(chest, snapshot, character, state)[0].elite, undefined);
  window.FOREVER_ELITE_QUEST_IDS = [794];
  assert.equal(obtainableSources(chest, snapshot, character, state)[0].elite, true);
});

test("a skipped dungeon's drops count again once a new dungeon list no longer has the dungeon", function obtainableFollowsDungeonList() {
  const ring = sampleItem({ id: 171, name: "Vault Ring", slot: "FINGER", itemSubclass: "Miscellaneous", sources: [{ type: "drop", npcId: 9, npc: "Vault Keeper", zone: "Vault Halls" }] });
  const { character, snapshot, state } = resetPlanner([ring], { skippedDungeons: ["Old Vault"] });
  const realDungeons = window.FOREVER_DUNGEONS;
  window.FOREVER_DUNGEONS = [{ name: "Old Vault", minLevel: 20, areas: ["Vault Halls"], questIds: [] }];
  assert.deepEqual(obtainableSources(ring, snapshot, character, state), []);
  window.FOREVER_DUNGEONS = [];
  assert.equal(obtainableSources(ring, snapshot, character, state).length, 1);
  window.FOREVER_DUNGEONS = realDungeons;
});

function tankWeapons(): Record<string, Item> {
  function quest(id: number): ItemSource[] {
    return [questSource(id, "Quest " + id, "Tanaris")];
  }
  return {
    wornMaul: sampleItem({ id: 300, name: "Worn Maul", slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Mace", stats: { STAMINA: 20 } }),
    sword: sampleItem({ id: 301, name: "Plain Sword", slot: "WEAPON", itemClass: "Weapon", itemSubclass: "Sword", stats: { STAMINA: 12 }, sources: quest(301) }),
    shield: sampleItem({ id: 302, name: "Plain Shield", slot: "SHIELD", itemSubclass: "Shield", stats: { STAMINA: 15 }, sources: quest(302) }),
    maul: sampleItem({ id: 303, name: "Better Maul", slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Mace", stats: { STAMINA: 24 }, sources: quest(303) }),
    bigMaul: sampleItem({ id: 304, name: "Big Maul", slot: "TWOHWEAPON", itemClass: "Weapon", itemSubclass: "Mace", stats: { STAMINA: 30 }, sources: quest(304) })
  };
}

test("behind a worn two-hander, a one-hander and an off hand are weighed together and both rows show the pair's share", function weighsPairBehindTwoHander() {
  const weapons = tankWeapons();
  const { character, snapshot, state } = resetPlanner([weapons.sword, weapons.shield, weapons.maul]);
  snapshot.className = "Paladin";
  snapshot.talentSpecs = ["paladin-protection"];
  snapshot.equipment.MAIN_HAND = weapons.wornMaul;
  forgetAllEntries();
  const ranking = rankEverySlot(snapshot, character, LOOKAHEAD_LEVELS, state);
  assert.equal(ranking.optionsBySlot.MAIN_HAND.best.item.name, "Plain Sword");
  assert.equal(ranking.optionsBySlot.OFF_HAND.best.item.name, "Plain Shield");
  assert.equal(gainView(ranking.optionsBySlot.MAIN_HAND.best, character, slotOf("MAIN_HAND")).share, "+35%");
  assert.equal(gainView(ranking.optionsBySlot.OFF_HAND.best, character, slotOf("OFF_HAND")).share, "+35%");
  assert.equal(slotGainBadge(ranking.optionsBySlot.OFF_HAND.best, character, slotOf("OFF_HAND")), "+35%");
});

test("the why-not tool gets the same weapon partners as the page: the best off hand for a one-hander, the best one-hander for an off hand", function sharesWeaponPartners() {
  const weapons = tankWeapons();
  const { character, snapshot, state } = resetPlanner([weapons.sword, weapons.shield, weapons.maul]);
  snapshot.className = "Paladin";
  snapshot.talentSpecs = ["paladin-protection"];
  assert.deepEqual(weaponPartners(character, snapshot, "paladin-protection", LOOKAHEAD_LEVELS, state), { mainHand: 0, offHand: 0 });
  snapshot.equipment.MAIN_HAND = weapons.wornMaul;
  forgetAllEntries();
  assert.deepEqual(weaponPartners(character, snapshot, "paladin-protection", LOOKAHEAD_LEVELS, state), { mainHand: 15, offHand: -8 });
});

test("a better two-hander still wins over a pair that gains less, and the off hand stays empty", function twoHanderBeatsWeakerPair() {
  const weapons = tankWeapons();
  const { character, snapshot, state } = resetPlanner([weapons.sword, weapons.shield, weapons.bigMaul]);
  snapshot.className = "Paladin";
  snapshot.talentSpecs = ["paladin-protection"];
  snapshot.equipment.MAIN_HAND = weapons.wornMaul;
  forgetAllEntries();
  const ranking = rankEverySlot(snapshot, character, LOOKAHEAD_LEVELS, state);
  assert.equal(ranking.optionsBySlot.MAIN_HAND.best.item.name, "Big Maul");
  assert.equal(ranking.optionsBySlot.MAIN_HAND.quicker, null);
  assert.equal(ranking.optionsBySlot.OFF_HAND, undefined);
});

test("a druid behind a staff gets no shield, and a class without one-handers to pair gets no off hand", function noShieldForDruid() {
  const weapons = tankWeapons();
  const { character, snapshot, state } = resetPlanner([weapons.shield]);
  snapshot.talentSpecs = ["druid-feral-bear"];
  snapshot.equipment.MAIN_HAND = weapons.wornMaul;
  forgetAllEntries();
  assert.deepEqual(rankedCandidatesForSlot(slotOf("OFF_HAND"), snapshot, character, LOOKAHEAD_LEVELS, state), []);
  assert.equal(rankEverySlot(snapshot, character, LOOKAHEAD_LEVELS, state).optionsBySlot.OFF_HAND, undefined);
});

test("hidden pair parts stay hidden on Refresh while the pair would still beat the worn two-hander", function keepsHiddenPairParts() {
  const weapons = tankWeapons();
  const { character, snapshot, state } = resetPlanner([weapons.sword, weapons.shield]);
  snapshot.className = "Paladin";
  snapshot.talentSpecs = ["paladin-protection"];
  snapshot.equipment.MAIN_HAND = weapons.wornMaul;
  forgetAllEntries();
  assert.equal(isUpgradeForAnySpec(weapons.sword, character, snapshot, LOOKAHEAD_LEVELS, state), true);
  assert.equal(isUpgradeForAnySpec(weapons.shield, character, snapshot, LOOKAHEAD_LEVELS, state), true);
  snapshot.equipment.MAIN_HAND = weapons.bigMaul;
  forgetAllEntries();
  assert.equal(isUpgradeForAnySpec(weapons.sword, character, snapshot, LOOKAHEAD_LEVELS, state), false);
});

test("the quests in your quest log follow a new quest log and a cleared cache", function followsQuestLog() {
  const { snapshot } = resetPlanner([]);
  const sources: ItemSource[] = [questSource(501, "Quest 501", "Tanaris"), questSource(502, "Quest 502", "Tanaris")];
  snapshot.questLog = [{ questId: 501, complete: false }];
  assert.deepEqual(questLogQuests(sources, snapshot).map(function idOf(source) { return source.questId; }), [501]);
  snapshot.questLog = [{ questId: 502, complete: false }];
  assert.deepEqual(questLogQuests(sources, snapshot).map(function idOf(source) { return source.questId; }), [502]);
  snapshot.questLog.push({ questId: 501, complete: true });
  forgetAllEntries();
  assert.deepEqual(questLogQuests(sources, snapshot).map(function idOf(source) { return source.questId; }), [501, 502]);
  snapshot.questLog = [];
  assert.deepEqual(questLogQuests(sources, snapshot), []);
});
