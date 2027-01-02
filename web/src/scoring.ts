import "./legacy.ts";
import { itemById } from "./item-catalog.ts";
import { armorTrainingLevel, armorTypeOf, isAccessory, levelWorn, OFF_HAND_WEAPONS } from "./item-levels.ts";
import { entriesFor, keyedCache } from "./keyed-cache.ts";
import { hasSkill } from "./quest-access.ts";
import { itemFaction } from "./sources.ts";
import type { AttackSpeed, Candidate, Character, CountedEffect, EffectValue, FolderData, Item, Swing, Proficiencies, RandomSuffix, SlotDefinition, Snapshot, SpecPreset, Stats, TalentGroup, TalentHit, TalentPlace, TalentSpecializations, TalentTreePoints, WeaponSkill, Weights } from "./types.ts";

interface SpecGroup {
  specKey: string;
  group: TalentGroup;
  groupIndex: number;
}

const CLOSE_TREE_SHARE = 0.5;

const MAIN_STATS = ["STRENGTH", "AGILITY", "INTELLECT", "ATTACK_POWER", "RANGED_ATTACK_POWER", "SPELL_POWER", "SPELL_HEALING_DONE"];
const SCORE_PER_MAIN_STAT: Record<string, number> = { healing: 2, stamina: 2 };

function rules() {
  return window.GAME_RULES;
}

function specForTalentTree(className: string, treeName: string | null): string | null {
  for (const specKey of rules().classSpecs[className] || []) {
    if (rules().specs[specKey].talentTree === treeName) {
      return specKey;
    }
  }
  return null;
}

function compareMostPointsFirst(first: TalentTreePoints, second: TalentTreePoints): number {
  return second.spent_points - first.spent_points;
}

function treesOfGroup(group: TalentGroup): string[] {
  const trees = (group.specializations || []).slice().sort(compareMostPointsFirst);
  const chosen: string[] = [];
  for (const tree of trees) {
    if (tree.spent_points > 0 && tree.spent_points >= trees[0].spent_points * CLOSE_TREE_SHARE) {
      chosen.push(tree.specialization_name);
    }
  }
  return chosen;
}

function compareActiveGroupFirst(first: TalentGroup, second: TalentGroup): number {
  return Number(Boolean(second.is_active)) - Number(Boolean(first.is_active));
}

function compareGroupFirst(first: SpecGroup, second: SpecGroup): number {
  return first.groupIndex - second.groupIndex;
}

function mostTrees(treesByGroup: string[][]): number {
  let most = 0;
  for (const trees of treesByGroup) {
    most = Math.max(most, trees.length);
  }
  return most;
}

function groupsBySpec(className: string, specializations: TalentSpecializations | null): SpecGroup[] {
  const detected: SpecGroup[] = [];
  if (specializations === null) {
    return detected;
  }
  const seen = new Set<string>();
  const groups = (specializations.specialization_groups || []).slice();
  groups.sort(compareActiveGroupFirst);
  const treesByGroup = groups.map(treesOfGroup);
  const rankCount = mostTrees(treesByGroup);
  for (let rank = 0; rank < rankCount; rank += 1) {
    for (let groupIndex = 0; groupIndex < groups.length; groupIndex += 1) {
      const specKey = specForTalentTree(className, treesByGroup[groupIndex][rank] || null);
      if (specKey !== null && !seen.has(specKey)) {
        seen.add(specKey);
        detected.push({ specKey: specKey, group: groups[groupIndex], groupIndex: groupIndex });
      }
    }
  }
  return detected.sort(compareGroupFirst);
}

function specKeyOf(entry: SpecGroup): string {
  return entry.specKey;
}

function isOffEntry(entry: SpecGroup): boolean {
  return entry.groupIndex > 0;
}

export function detectTalentSpecs(className: string, specializations: TalentSpecializations | null): string[] {
  return groupsBySpec(className, specializations).map(specKeyOf);
}

export function detectOffTalentSpecs(className: string, specializations: TalentSpecializations | null): string[] {
  return groupsBySpec(className, specializations).filter(isOffEntry).map(specKeyOf);
}

export function detectTalentHit(className: string, specializations: TalentSpecializations | null): (TalentHit | null)[] {
  return groupsBySpec(className, specializations).map(function hitOf(entry) {
    return entry.group.hit || null;
  });
}

function pointsByTree(entry: SpecGroup): Record<string, number> {
  const points: Record<string, number> = {};
  for (const tree of entry.group.specializations || []) {
    points[tree.specialization_name] = tree.spent_points;
  }
  return points;
}

export function detectTalentPoints(className: string, specializations: TalentSpecializations | null): Record<string, number>[] {
  return groupsBySpec(className, specializations).map(pointsByTree);
}

export function specWithoutTalents(className: string): string {
  const classSpecKeys = rules().classSpecs[className] || ["druid-feral-cat"];
  return classSpecKeys[0];
}

export function talentSpecsOf(snapshot: Snapshot): string[] {
  const specs = snapshot.talentSpecs || [];
  if (specs.length > 0) {
    return specs;
  }
  return [specWithoutTalents(snapshot.className)];
}

export function inFeralForm(character: Character, specKey: string): string {
  if (specKey === rules().feralSpecs.cat && character.feralForm === "bear") {
    return rules().feralSpecs.bear;
  }
  return specKey;
}

export function characterSpecs(character: Character, snapshot: Snapshot): string[] {
  return talentSpecsOf(snapshot).map(function resolvedSpec(specKey) {
    return inFeralForm(character, specKey);
  });
}

export function hasFeralSpec(snapshot: Snapshot): boolean {
  return (snapshot.talentSpecs || []).indexOf(rules().feralSpecs.cat) !== -1;
}

export function levelsInDungeons(character: Character): boolean {
  return rules().playstyles[characterPlaystyle(character)].levelsInDungeons === true;
}

export function characterPlaystyle(character: Character): string {
  if (character.playstyle && rules().playstyles[character.playstyle]) {
    return character.playstyle;
  }
  return rules().defaultPlaystyle;
}

export function chosenTalentSpec(character: Character, snapshot: Snapshot): string {
  const specs = talentSpecsOf(snapshot);
  if (character.spec !== undefined && specs.indexOf(character.spec) !== -1) {
    return character.spec;
  }
  const offSpecs = snapshot.offTalentSpecs || [];
  if (character.gearFor === "off" && offSpecs.length > 0) {
    return offSpecs[0];
  }
  return specs[0];
}

export function activeSpec(character: Character, snapshot: Snapshot): string {
  return inFeralForm(character, chosenTalentSpec(character, snapshot));
}

export function isPvpRuleset(snapshot: Snapshot): boolean {
  return [rules().pvpRuleset, rules().rpPvpRuleset, rules().hardcorePvpRuleset].indexOf(snapshot.ruleset) !== -1;
}

export function isKnownSpec(specKey: string): boolean {
  return rules().specs[specKey] !== undefined;
}

export function specPreset(specKey: string): SpecPreset {
  return rules().specPresets[rules().specs[specKey].preset];
}

const HASTE_RATING_PER_PERCENT = 10;
const HIT_RATING_PER_PERCENT = 10;
const CRIT_RATING_PER_PERCENT = 14;
const DODGE_RATING_PER_PERCENT = 12;
const CRIT_STATS: Record<AttackSpeed, string> = { melee: "AGILITY", ranged: "AGILITY", spells: "INTELLECT" };
const CRIT_PER_INTELLECT = 0.0167;
const CRIT_PER_AGILITY = 0.05;
const CLASS_CRIT_PER_AGILITY: Record<string, number> = { Hunter: 0.0189, Rogue: 0.0345 };
const LEVEL_OF_WEIGHTS = 60;
const LEVEL_POWERS: Record<string, number> = {
  HIT_RATING: 2, CRIT_RATING: 2, HASTE_RATING: 2, EXPERTISE_RATING: 2, DEFENSE_SKILL_RATING: 2, DODGE_RATING: 2, PARRY_RATING: 2, SPELL_PENETRATION: 1
};
const DUAL_WIELD_HIT_PAST_CAP = 0.5;

const SPEED_STATS: Record<AttackSpeed, string[]> = {
  melee: ["ATTACK_SPEED_PERCENT", "MELEE_SPEED_PERCENT"],
  ranged: ["ATTACK_SPEED_PERCENT", "RANGED_SPEED_PERCENT"],
  spells: ["CASTING_SPEED_PERCENT"]
};

const PERCENT_STATS = ["ATTACK_SPEED_PERCENT", "MELEE_SPEED_PERCENT", "RANGED_SPEED_PERCENT", "CASTING_SPEED_PERCENT"];

export function isPercentStat(statKey: string): boolean {
  return PERCENT_STATS.indexOf(statKey) !== -1;
}

function critPerPoint(className: string, statKey: string): number {
  if (statKey === "INTELLECT") {
    return CRIT_PER_INTELLECT;
  }
  return CLASS_CRIT_PER_AGILITY[className] || CRIT_PER_AGILITY;
}

function percentPart(weights: Weights, className: string, statKey: string): number {
  const perPercent = (weights.CRIT_RATING || 0) * CRIT_RATING_PER_PERCENT + (weights.DODGE_RATING || 0) * DODGE_RATING_PER_PERCENT;
  return Math.min(weights[statKey], perPercent * critPerPoint(className, statKey));
}

function talentShare(place: TalentPlace, points: Record<string, number> | null): number {
  if (points === null) {
    return 1;
  }
  return Math.min(1, Math.max(0, (points[place.tree] || 0) - place.afterPoints) / place.ranks);
}

function addTalentWeights(weights: Weights, specKey: string, points: Record<string, number> | null): void {
  for (const talent of rules().specs[specKey].talents || []) {
    weights[talent.stat] += talent.weight * talentShare(rules().talentPlaces[talent.name], points);
  }
}

function weighCritStatAtLevel(weights: Weights, level: number, className: string, critStat: string): void {
  if (weights[critStat]) {
    weights[critStat] = weights[critStat] - percentPart(weights, className, critStat) * (1 - level / LEVEL_OF_WEIGHTS);
  }
}

function weighStatsAtLevel(weights: Weights, level: number): void {
  for (const statKey of Object.keys(LEVEL_POWERS)) {
    if (weights[statKey]) {
      weights[statKey] = weights[statKey] * Math.pow(level / LEVEL_OF_WEIGHTS, LEVEL_POWERS[statKey]);
    }
  }
}

function addSpeedWeights(weights: Weights, speed: AttackSpeed): void {
  for (const statKey of SPEED_STATS[speed] || []) {
    weights[statKey] = (weights.HASTE_RATING || 0) * HASTE_RATING_PER_PERCENT;
  }
}

function mainStatWeight(weights: Weights): number {
  let strongest = 0;
  for (const statKey of MAIN_STATS) {
    strongest = Math.max(strongest, weights[statKey] || 0);
  }
  return strongest;
}

function mainStatPoints(weights: Weights, unit: string): number {
  return Math.max(mainStatWeight(weights), weights.STAMINA || 0) * (SCORE_PER_MAIN_STAT[unit] || 1);
}

function hitRatingOf(item: Item | null | undefined, weights: Weights): number {
  if (item === null || item === undefined || item.stats === undefined) {
    return 0;
  }
  const rating = item.stats.HIT_RATING || 0;
  if (!weights.RANGED_HIT_RATING) {
    return rating;
  }
  return rating + (item.stats.RANGED_HIT_RATING || 0);
}

function wornHitRating(snapshot: Snapshot, weights: Weights): number {
  let rating = 0;
  for (const slotDefinition of rules().equipmentSlots) {
    if (!slotDefinition.cosmetic) {
      rating += hitRatingOf(snapshot.equipment[slotDefinition.key], weights);
    }
  }
  return rating;
}

function isDualWielding(snapshot: Snapshot): boolean {
  const offHand = snapshot.equipment.OFF_HAND;
  return offHand !== undefined && OFF_HAND_WEAPONS.indexOf(offHand.slot) !== -1;
}

function specPosition(character: Character, snapshot: Snapshot, specKey: string): number {
  return characterSpecs(character, snapshot).indexOf(specKey);
}

function talentHitOf(character: Character, snapshot: Snapshot, specKey: string): TalentHit {
  return (snapshot.talentHit || [])[specPosition(character, snapshot, specKey)] || { melee: 0, spell: 0 };
}

function talentPointsOf(character: Character, snapshot: Snapshot, specKey: string): Record<string, number> | null {
  const position = specPosition(character, snapshot, specKey);
  if (position === -1) {
    return null;
  }
  return (snapshot.talentPoints || [])[position] || {};
}

function addRangedHitWeight(weights: Weights, speed: AttackSpeed): void {
  if (speed === "ranged" && weights.HIT_RATING) {
    weights.RANGED_HIT_RATING = weights.HIT_RATING;
  }
}

function addHitCap(weights: Weights, character: Character, snapshot: Snapshot, specKey: string): void {
  if (!weights.HIT_RATING) {
    return;
  }
  const caps = rules().playstyles[characterPlaystyle(character)].hitCaps;
  const talentHit = talentHitOf(character, snapshot, specKey);
  const speed = specPreset(specKey).speed;
  let room = caps.melee - talentHit.melee;
  if (speed === "spells") {
    room = caps.spells - talentHit.spell;
  }
  weights.HIT_ROOM_RATING = Math.max(0, room) * HIT_RATING_PER_PERCENT;
  weights.HIT_PAST_CAP_SHARE = 0;
  if (speed === "melee" && isDualWielding(snapshot)) {
    weights.HIT_PAST_CAP_SHARE = DUAL_WIELD_HIT_PAST_CAP;
  }
}

function wandDamageLastLevel(character: Character): number {
  return rules().playstyles[characterPlaystyle(character)].wandDamageLastLevel || 0;
}

function wandDamageWeight(character: Character, snapshot: Snapshot, specKey: string): number {
  if (specPreset(specKey).speed !== "spells" || snapshot.level > wandDamageLastLevel(character)) {
    return 0;
  }
  return rules().playstyles[characterPlaystyle(character)].wandDamageWeight || 0;
}

export function weightsForSpec(character: Character, snapshot: Snapshot, specKey: string): Weights {
  const playstyle = rules().playstyles[characterPlaystyle(character)];
  const preset = specPreset(specKey);
  const weights: Weights = Object.assign({}, preset.weights);
  addTalentWeights(weights, specKey, talentPointsOf(character, snapshot, specKey));
  weighCritStatAtLevel(weights, snapshot.level, snapshot.className, CRIT_STATS[preset.speed]);
  weighStatsAtLevel(weights, snapshot.level);
  for (const statKey of Object.keys(playstyle.multipliers)) {
    if (weights[statKey]) {
      weights[statKey] = weights[statKey] * playstyle.multipliers[statKey];
    }
  }
  if (playstyle.pvpRulesetStaminaShare && isPvpRuleset(snapshot)) {
    weights.STAMINA = Math.max(weights.STAMINA || 0, playstyle.pvpRulesetStaminaShare * mainStatWeight(weights));
  }
  weights.RANGED_DPS = weights.RANGED_DPS || wandDamageWeight(character, snapshot, specKey);
  addSpeedWeights(weights, preset.speed);
  addRangedHitWeight(weights, preset.speed);
  const swing = mainHandSwing(snapshot);
  weights.SWING_SECONDS = swing.seconds;
  weights.SWING_AVERAGE_HIT = swing.averageHit;
  addHitCap(weights, character, snapshot, specKey);
  weights.MAIN_STAT_POINTS = mainStatPoints(weights, preset.unit);
  return weights;
}

export function characterWeights(character: Character, snapshot: Snapshot): Weights {
  return weightsForSpec(character, snapshot, activeSpec(character, snapshot));
}

function isRangedWeapon(item: Item): boolean {
  return item.slot === "RANGED" || item.slot === "RANGEDRIGHT" || item.slot === "THROWN";
}

export function weaponDamageWeight(item: Item, weights: Weights, slotKey: string): number {
  if (isRangedWeapon(item)) {
    return weights.RANGED_DPS || 0;
  }
  if (slotKey === "OFF_HAND" || item.slot === "WEAPONOFFHAND") {
    return weights.OFF_HAND_DPS || 0;
  }
  return weights.MAIN_HAND_DPS || 0;
}

function itemArmor(item: Item): number {
  if (item.armor !== undefined) {
    return item.armor;
  }
  const known = itemById(item.id);
  if (known === null) {
    return 0;
  }
  return known.armor || 0;
}

function rangedAttackPowerOf(stats: Stats): number {
  if (stats.RANGED_ATTACK_POWER === undefined) {
    return stats.ATTACK_POWER || 0;
  }
  return stats.RANGED_ATTACK_POWER;
}

function statsScore(stats: Stats, weights: Weights): number {
  let score = 0;
  for (const statKey of Object.keys(stats)) {
    if (weights[statKey]) {
      score += stats[statKey] * weights[statKey];
    }
  }
  if (weights.RANGED_ATTACK_POWER && stats.ATTACK_POWER && stats.RANGED_ATTACK_POWER === undefined) {
    score += stats.ATTACK_POWER * weights.RANGED_ATTACK_POWER;
  }
  return score;
}

export function countedEffects(item: Item): Record<string, CountedEffect> {
  const all = window.FOREVER_ITEM_EFFECTS;
  if (!all || !all[item.id]) {
    return {};
  }
  return all[item.id];
}

const SECONDS_PER_MINUTE = 60;
const MANA_REGENERATION_SECONDS = 5;

const DECIMAL_ERROR = 0.000001;

export function oneDecimal(value: number): number {
  return Math.round(value * 10 + DECIMAL_ERROR) / 10;
}

function weaponSwing(item: Item | null | undefined): Swing {
  if (!item || !item.weapon || !item.weapon.speed) {
    return { seconds: 0, averageHit: 0 };
  }
  return { seconds: item.weapon.speed, averageHit: ((item.weapon.minimumDamage || 0) + (item.weapon.maximumDamage || 0)) / 2 };
}

export function mainHandSwing(snapshot: Snapshot | null | undefined): Swing {
  if (!snapshot || !snapshot.equipment) {
    return weaponSwing(null);
  }
  return weaponSwing(snapshot.equipment.MAIN_HAND);
}

function swingOf(item: Item, mainHand: Swing): Swing {
  if (item.weapon) {
    return weaponSwing(item);
  }
  return mainHand;
}

function procsPerSecond(effect: CountedEffect, swing: Swing): number {
  let perSecond = 0;
  if (effect.ppm) {
    perSecond = effect.ppm / SECONDS_PER_MINUTE;
  } else if (effect.perHit && swing.seconds > 0) {
    perSecond = effect.perHit / swing.seconds;
  }
  if (perSecond > 0 && effect.icdSeconds) {
    perSecond = 1 / (effect.icdSeconds + 1 / perSecond);
  }
  return perSecond;
}

function addStat(stats: Stats, statKey: string, amount: number): void {
  stats[statKey] = oneDecimal((stats[statKey] || 0) + amount);
}

export function mergedStats(first: Stats, second: Stats): Stats {
  const merged = Object.assign({}, first);
  for (const statKey of Object.keys(second)) {
    addStat(merged, statKey, second[statKey]);
  }
  if (merged.RANGED_ATTACK_POWER !== undefined) {
    merged.RANGED_ATTACK_POWER = oneDecimal(rangedAttackPowerOf(first) + rangedAttackPowerOf(second));
  }
  return merged;
}

export function effectValue(effect: CountedEffect, item: Item, mainHand: Swing): EffectValue {
  const value: EffectValue = { stats: Object.assign({}, effect.stats || {}), damagePerSecond: 0, perMinute: null };
  if (effect.everySeconds) {
    const every = effect.everySeconds;
    for (const buff of effect.buffs || []) {
      addStat(value.stats, buff.stat, buff.amount * Math.min(1, buff.seconds / every));
    }
    if (effect.mana) {
      addStat(value.stats, "MANA_REGENERATION", effect.mana / every * MANA_REGENERATION_SECONDS);
    }
    return value;
  }
  const swing = swingOf(item, mainHand);
  const perSecond = procsPerSecond(effect, swing);
  if (perSecond <= 0) {
    return value;
  }
  value.perMinute = oneDecimal(perSecond * SECONDS_PER_MINUTE);
  value.damagePerSecond = oneDecimal(((effect.damage || 0) + (effect.weaponHits || 0) * swing.averageHit) * perSecond);
  for (const buff of effect.buffs || []) {
    addStat(value.stats, buff.stat, buff.amount * (1 - Math.exp(-perSecond * buff.seconds)));
  }
  return value;
}

function effectsScore(item: Item, weights: Weights, slotKey: string): number {
  let score = 0;
  const effects = countedEffects(item);
  for (const text of Object.keys(effects)) {
    const value = effectValue(effects[text], item, { seconds: weights.SWING_SECONDS || 0, averageHit: weights.SWING_AVERAGE_HIT || 0 });
    score += statsScore(value.stats, weights);
    if (item.weapon) {
      score += value.damagePerSecond * weaponDamageWeight(item, weights, slotKey);
    } else {
      score += value.damagePerSecond * (weights.MAIN_HAND_DPS || 0);
    }
  }
  return score;
}

export function exactItemScore(item: Item, weights: Weights, slotKey: string): number {
  let score = statsScore(item.stats || {}, weights) + effectsScore(item, weights, slotKey);
  if (item.weapon) {
    score += item.weapon.damagePerSecond * weaponDamageWeight(item, weights, slotKey);
  }
  if (weights.ARMOR) {
    score += itemArmor(item) * weights.ARMOR;
  }
  return score;
}

export function itemScore(item: Item | null | undefined, weights: Weights, slotKey: string): number {
  if (item === null || item === undefined) {
    return 0;
  }
  return oneDecimal(exactItemScore(item, weights, slotKey));
}

export function itemWithSuffix(item: Item, suffix: RandomSuffix): Item {
  return Object.assign({}, item, { name: item.name + " " + suffix.name, stats: mergedStats(item.stats, suffix.stats), suffix: suffix });
}

function bestVariantAmong(start: Item, others: Item[], weights: Weights, slotKey: string): Item {
  let best = start;
  let bestScore = itemScore(start, weights, slotKey);
  for (const variant of others) {
    const score = itemScore(variant, weights, slotKey);
    if (score > bestScore) {
      best = variant;
      bestScore = score;
    }
  }
  return best;
}

const variantsOfItem = keyedCache<Item[], Item>();

function suffixVariants(item: Item, suffixes: RandomSuffix[]): Item[] {
  const known = entriesFor(variantsOfItem, [window.FOREVER_ITEMS]);
  let variants = known.get(item);
  if (variants === undefined) {
    variants = suffixes.map(function withSuffix(suffix) {
      return itemWithSuffix(item, suffix);
    });
    known.set(item, variants);
  }
  return variants;
}

export function bestSuffixVariant(item: Item, weights: Weights, slotKey: string): Item {
  if (!item.randomSuffixes) {
    return item;
  }
  return bestVariantAmong(item, suffixVariants(item, item.randomSuffixes), weights, slotKey);
}

export function bestOwnedVariant(item: Item, ownedItems: Item[], weights: Weights, slotKey: string): Item {
  if (ownedItems.length === 0) {
    return bestSuffixVariant(item, weights, slotKey);
  }
  return bestVariantAmong(ownedItems[0], ownedItems.slice(1), weights, slotKey);
}

function weaponProficiency(proficiencies: Proficiencies, item: Item): string[] {
  if (item.slot === "WEAPONOFFHAND" && proficiencies.dualWieldFromLevel === undefined) {
    return [];
  }
  return proficiencies[weaponHands(item)];
}

function weaponHands(item: Item): WeaponSkill["hands"] {
  if (item.slot === "TWOHWEAPON") {
    return "twoHand";
  }
  if (isRangedWeapon(item)) {
    return "ranged";
  }
  return "oneHand";
}

export function weaponTypeOf(clientName: string): string {
  for (const skill of rules().weaponSkills) {
    if (skill.name === clientName) {
      return skill.subclass;
    }
  }
  return clientName;
}

function weaponSkillOf(item: Item): WeaponSkill | null {
  if (item.itemClass !== "Weapon") {
    return null;
  }
  const hands = weaponHands(item);
  for (const skill of rules().weaponSkills) {
    if (skill.hands === hands && skill.subclass === item.itemSubclass) {
      return skill;
    }
  }
  return null;
}

export function untrainedWeaponSkill(item: Item, snapshot: Snapshot): WeaponSkill | null {
  const skill = weaponSkillOf(item);
  if (skill === null || snapshot.weaponSpells === undefined || snapshot.weaponSpells.indexOf(skill.spellId) !== -1) {
    return null;
  }
  return skill;
}

const NEEDED_PROFESSION = /^Requires (.+) \((\d+)\)$/;

function hasNeededProfession(item: Item, snapshot: Snapshot): boolean {
  const needed = NEEDED_PROFESSION.exec(item.skill || "");
  return needed === null || hasSkill(snapshot, needed[1], Number(needed[2]));
}

export function canUseItem(item: Item, snapshot: Snapshot, folder: FolderData): boolean {
  const proficiencies = rules().classProficiencies[snapshot.className];
  if (item.classes && item.classes.indexOf(snapshot.className) === -1) {
    return false;
  }
  if (!hasNeededProfession(item, snapshot)) {
    return false;
  }
  const faction = itemFaction(item, folder);
  if (faction !== null && faction !== snapshot.factionType) {
    return false;
  }
  if (!proficiencies || isAccessory(item)) {
    return true;
  }
  const armorType = armorTypeOf(item);
  if (armorType !== null) {
    return proficiencies.armor.indexOf(armorType) !== -1;
  }
  if (item.itemClass === "Weapon") {
    return weaponProficiency(proficiencies, item).indexOf(item.itemSubclass) !== -1;
  }
  return false;
}

const ARMOR_TYPES = ["Cloth", "Leather", "Mail", "Plate"];

export function bestArmorType(className: string, level: number): string | null {
  const proficiencies = rules().classProficiencies[className];
  if (!proficiencies) {
    return null;
  }
  let best: string | null = null;
  for (const armorType of ARMOR_TYPES) {
    if (proficiencies.armor.indexOf(armorType) !== -1 && armorTrainingLevel(className, armorType) <= level) {
      best = armorType;
    }
  }
  return best;
}

function isMeleeWeapon(item: Item): boolean {
  return item.itemClass === "Weapon" && !isRangedWeapon(item);
}

function suitsSpecAt(level: number, item: Item, specKey: string, className: string): boolean {
  const spec = rules().specs[specKey];
  if (spec.daggersFromLevel !== undefined && isMeleeWeapon(item)) {
    return item.itemSubclass === "Dagger" || level < spec.daggersFromLevel;
  }
  const armorType = armorTypeOf(item);
  if (!spec.bestArmorOnly || armorType === null || ARMOR_TYPES.indexOf(armorType) === -1) {
    return true;
  }
  return armorType === bestArmorType(className, level);
}

export function suitsSpec(item: Item, specKey: string, snapshot: Snapshot, folder: FolderData): boolean {
  return suitsSpecAt(levelWorn(item, snapshot, folder), item, specKey, snapshot.className);
}

function levelsGearChanges(specKey: string, className: string): number[] {
  const armorLevels = ARMOR_TYPES.map(function trainedAt(armorType) {
    return armorTrainingLevel(className, armorType);
  });
  return armorLevels.concat(rules().specs[specKey].daggersFromLevel || []);
}

export function levelItStopsCounting(item: Item, wornFrom: number, specKey: string, character: Character, snapshot: Snapshot): number | null {
  if (item.itemSubclass === "Wand" && wandDamageWeight(character, snapshot, specKey) > 0) {
    return wandDamageLastLevel(character) + 1;
  }
  const levels = levelsGearChanges(specKey, snapshot.className).filter(function isOutgrownAt(level) {
    return level > wornFrom && !suitsSpecAt(level, item, specKey, snapshot.className);
  });
  if (levels.length === 0) {
    return null;
  }
  return Math.min(...levels);
}

export function isTwoHanded(item: Item | null | undefined): boolean {
  return item !== null && item !== undefined && item.slot === "TWOHWEAPON";
}

export function slotItemTypes(slotDefinition: SlotDefinition, snapshot: Snapshot): string[] {
  const types = slotDefinition.itemSlots.slice();
  const proficiencies = rules().classProficiencies[snapshot.className];
  if (slotDefinition.key === "OFF_HAND" && proficiencies && proficiencies.dualWieldFromLevel !== undefined) {
    types.push(...OFF_HAND_WEAPONS);
  }
  return types;
}

export interface WornItem {
  slotKey: string;
  item: Item;
}

export function pairedSlotOf(slotDefinition: SlotDefinition): SlotDefinition | null {
  return slotDefinitionByKey(slotDefinition.pairedWith || "");
}

export function pairKeys(slotKey: string): string[] {
  const slotDefinition = slotDefinitionByKey(slotKey);
  if (slotDefinition === null || !slotDefinition.pairedWith) {
    return [slotKey];
  }
  return [slotKey, slotDefinition.pairedWith];
}

export function beatsWornItem(slotKey: string, item: Item, weights: Weights, snapshot: Snapshot, partnerGain: number): boolean {
  const slotDefinition = slotDefinitionByKey(slotKey);
  if (slotDefinition === null) {
    return false;
  }
  return exactSlotGain(slotDefinition, snapshot, item, weights) + partnerGain > 0;
}

export function replacedSlotKeys(slotDefinition: SlotDefinition, twoHanded: boolean): string[] {
  if (slotDefinition.key === "MAIN_HAND" && twoHanded) {
    return ["MAIN_HAND", "OFF_HAND"];
  }
  return [slotDefinition.key];
}

function wornItemsReplaced(slotDefinition: SlotDefinition, snapshot: Snapshot, twoHanded: boolean): WornItem[] {
  const worn: WornItem[] = [];
  for (const slotKey of replacedSlotKeys(slotDefinition, twoHanded)) {
    const item = snapshot.equipment[slotKey];
    if (item) {
      worn.push({ slotKey: slotKey, item: item });
    }
  }
  return worn;
}

export function replacedItems(slotDefinition: SlotDefinition, snapshot: Snapshot, item: Item): WornItem[] {
  return wornItemsReplaced(slotDefinition, snapshot, isTwoHanded(item));
}

export function slotBaseline(slotDefinition: SlotDefinition, snapshot: Snapshot, twoHanded: boolean, weights: Weights): number {
  let baseline = 0;
  for (const worn of wornItemsReplaced(slotDefinition, snapshot, twoHanded)) {
    baseline += itemScore(worn.item, weights, worn.slotKey);
  }
  return baseline;
}

function countedHitRating(rating: number, room: number, pastCapShare: number): number {
  return Math.min(rating, room) + Math.max(0, rating - room) * pastCapShare;
}

function hitPastCapCorrection(slotDefinition: SlotDefinition, snapshot: Snapshot, item: Item, weights: Weights): number {
  if (weights.HIT_ROOM_RATING === undefined) {
    return 0;
  }
  const twoHanded = isTwoHanded(item);
  let replaced = 0;
  for (const worn of wornItemsReplaced(slotDefinition, snapshot, twoHanded)) {
    replaced += hitRatingOf(worn.item, weights);
  }
  let pastCapShareAfter = weights.HIT_PAST_CAP_SHARE;
  if (twoHanded) {
    pastCapShareAfter = 0;
  }
  const before = wornHitRating(snapshot, weights);
  const after = before - replaced + hitRatingOf(item, weights);
  const counted = countedHitRating(after, weights.HIT_ROOM_RATING, pastCapShareAfter) - countedHitRating(before, weights.HIT_ROOM_RATING, weights.HIT_PAST_CAP_SHARE);
  return (counted - (after - before)) * weights.HIT_RATING;
}

export function exactWornScore(slotDefinition: SlotDefinition, snapshot: Snapshot, item: Item, weights: Weights): number {
  return exactItemScore(item, weights, slotDefinition.key) + hitPastCapCorrection(slotDefinition, snapshot, item, weights);
}

export function gainOverBaseline(slotDefinition: SlotDefinition, snapshot: Snapshot, item: Item, weights: Weights, baseline: number): number {
  return oneDecimal(exactWornScore(slotDefinition, snapshot, item, weights) - baseline);
}

export function exactSlotGain(slotDefinition: SlotDefinition, snapshot: Snapshot, item: Item, weights: Weights): number {
  return gainOverBaseline(slotDefinition, snapshot, item, weights, slotBaseline(slotDefinition, snapshot, isTwoHanded(item), weights));
}

export function slotDefinitionByKey(slotKey: string): SlotDefinition | null {
  for (const slotDefinition of rules().equipmentSlots) {
    if (slotDefinition.key === slotKey) {
      return slotDefinition;
    }
  }
  return null;
}

const WORTHWHILE_SLOT_SHARE = 0.05;
const FREE_ON_PATH_SLOT_SHARE = 0.025;
export function slotShare(gain: number, baseline: number): number {
  if (baseline <= 0) {
    return 1;
  }
  return gain / baseline;
}

export function isAtLeast(amount: number, bar: number): boolean {
  return amount >= bar - DECIMAL_ERROR;
}

export function hasSlotShare(gain: number, baseline: number, share: number): boolean {
  return gain > 0 && isAtLeast(gain, baseline * share);
}

export function isWorthwhileGain(gain: number, baseline: number): boolean {
  return hasSlotShare(gain, baseline, WORTHWHILE_SLOT_SHARE);
}

export function isWorthwhileOnPath(gain: number, baseline: number): boolean {
  return hasSlotShare(gain, baseline, FREE_ON_PATH_SLOT_SHARE);
}

export function lowestCountedShare(routeActive: boolean): number {
  if (routeActive) {
    return FREE_ON_PATH_SLOT_SHARE;
  }
  return WORTHWHILE_SLOT_SHARE;
}

export interface SlotGain {
  slotDefinition: SlotDefinition;
  gain: number;
  baseline: number;
}

export function wearsTwoHander(snapshot: Snapshot): boolean {
  return isTwoHanded(snapshot.equipment.MAIN_HAND);
}

export function isWeaponSlot(slotDefinition: SlotDefinition): boolean {
  return slotDefinition.key === "MAIN_HAND" || slotDefinition.key === "OFF_HAND";
}

function isOffHandBehindTwoHander(slotDefinition: SlotDefinition, snapshot: Snapshot): boolean {
  return slotDefinition.key === "OFF_HAND" && wearsTwoHander(snapshot);
}

export interface WeaponPartners {
  mainHand: number;
  offHand: number | null;
}

export const NO_WEAPON_PARTNERS: WeaponPartners = { mainHand: 0, offHand: 0 };

export function isWeaponPairPart(slotDefinition: SlotDefinition, snapshot: Snapshot, item: Item): boolean {
  return wearsTwoHander(snapshot) && !isTwoHanded(item) && isWeaponSlot(slotDefinition);
}

export function isClosedOffHand(slotDefinition: SlotDefinition, snapshot: Snapshot, partners: WeaponPartners): boolean {
  return isOffHandBehindTwoHander(slotDefinition, snapshot) && partners.offHand === null;
}

export function partnerGainOf(slotDefinition: SlotDefinition, snapshot: Snapshot, item: Item, partners: WeaponPartners): number | null {
  if (!isWeaponPairPart(slotDefinition, snapshot, item)) {
    return 0;
  }
  if (slotDefinition.key === "MAIN_HAND") {
    return partners.mainHand;
  }
  return partners.offHand;
}

export function shareBaseline(slotDefinition: SlotDefinition, snapshot: Snapshot, twoHanded: boolean, weights: Weights): number {
  if (isOffHandBehindTwoHander(slotDefinition, snapshot)) {
    return itemScore(snapshot.equipment.MAIN_HAND, weights, "MAIN_HAND");
  }
  return slotBaseline(slotDefinition, snapshot, twoHanded, weights);
}

export function gainShare(candidate: Candidate, character: Character, snapshot: Snapshot, slotDefinition: SlotDefinition): number {
  const baseline = shareBaseline(slotDefinition, snapshot, isTwoHanded(candidate.item), characterWeights(character, snapshot));
  return slotShare(candidate.gain, baseline) * 100;
}

export function slotsForItem(item: Item, snapshot: Snapshot): SlotDefinition[] {
  return rules().equipmentSlots.filter(function holdsItem(slotDefinition: SlotDefinition) {
    return !slotDefinition.cosmetic && slotItemTypes(slotDefinition, snapshot).indexOf(item.slot) !== -1;
  });
}

export function gainsInEverySlot(item: Item, snapshot: Snapshot, weights: Weights, ownedItems: Item[], partners: WeaponPartners): SlotGain[] {
  const gains: SlotGain[] = [];
  for (const slotDefinition of slotsForItem(item, snapshot)) {
    const variant = bestOwnedVariant(item, ownedItems, weights, slotDefinition.key);
    const partnerGain = partnerGainOf(slotDefinition, snapshot, variant, partners);
    if (partnerGain !== null) {
      gains.push({ slotDefinition: slotDefinition, gain: exactSlotGain(slotDefinition, snapshot, variant, weights) + partnerGain, baseline: shareBaseline(slotDefinition, snapshot, isTwoHanded(variant), weights) });
    }
  }
  return gains;
}

export function specLabel(specKey: string): string {
  return rules().specs[specKey].label;
}
