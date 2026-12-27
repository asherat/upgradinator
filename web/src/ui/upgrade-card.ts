import "../legacy.ts";
import { dungeonOfSource, pathPlace, routeLegs } from "../route.ts";
import { activeSpec, characterWeights, countedEffects, effectValue, isPercentStat, isTwoHanded, mainHandSwing, replacedItems, shareBaseline, slotShare, specPreset, untrainedWeaponSkill, weaponDamageWeight } from "../scoring.ts";
import type { WornItem } from "../scoring.ts";
import { itemById } from "../item-catalog.ts";
import { isLevelEstimated, itemUsableLevel } from "../item-levels.ts";
import { meetsReputation, reputationNeedText, reputationRequirementText, unmetLearningReputation } from "../reputations.ts";
import { averageMaterialCost, cheapestCost, learningPrice } from "../source-costs.ts";
import { isBuyableOnAuctionHouse, obtainableSources, questsThenDrops } from "../sources.ts";
import { craftingItem } from "../crafting-plan.ts";
import type { CraftLearning } from "../craft-learning.ts";
import { favorNote, learningTitle, patternText } from "./craft-pattern.ts";
import type { Candidate, Character, CountedEffect, CraftSource, EffectValue, Item, ItemSource, SlotDefinition, Snapshot, Stats, Swing } from "../types.ts";
import { reachProblem } from "../upgrades.ts";
import { setBreakOf } from "../item-sets.ts";
import { enchantIsCounted, enchantText } from "../enchants.ts";
import type { ReachProblem } from "../upgrades.ts";
import { tierColor } from "./tiers.ts";
import { placeForSource } from "./map-popover.ts";
import { factionLetterOf, formatMoney, isListed, priceFor, qualityClass, unitCost } from "../prices.ts";
import { CREATURE_RANK, questStarterFor } from "../questie.ts";
import { selectedPlayer, snapshotOf, state } from "../state.ts";
import { itemTypeText, statLabel, withItemType } from "./tooltip.ts";
import type { Tooltip, TooltipLine } from "./tooltip.ts";


const CREATURE_RANKS: Record<string, string> = { [CREATURE_RANK.elite]: "elite", [CREATURE_RANK.rareElite]: "rare elite", [CREATURE_RANK.boss]: "boss", [CREATURE_RANK.rare]: "rare" };

export interface PlaceOnMap {
  zone: string;
  x: number | null;
  y: number | null;
  caption: string;
}

export function joinDetails(parts: (string | undefined)[]): string {
  const filled: string[] = [];
  for (const part of parts) {
    if (part) {
      filled.push(part);
    }
  }
  if (filled.length === 0) {
    return "";
  }
  return " (" + filled.join(", ") + ")";
}

export function creatureLevelText(source: ItemSource): string {
  const minimum = Number(source.minLevel) || 0;
  const maximum = Number(source.maxLevel) || 0;
  if (!minimum) {
    return "";
  }
  if (maximum && maximum !== minimum) {
    return "level " + minimum + "-" + maximum;
  }
  return "level " + minimum;
}

export function questPrefix(source: ItemSource): string {
  if (source.elite) {
    return "Elite quest: ";
  }
  return "Quest: ";
}

export function questLevelText(source: ItemSource): string {
  if (source.elite && source.questLevel) {
    return "level " + source.questLevel + ", bring a group";
  }
  if (source.elite) {
    return "bring a group";
  }
  if (source.questLevel) {
    return "level " + source.questLevel;
  }
  if (source.level) {
    return "level " + source.level;
  }
  return "";
}

export function creatureRankText(rank: unknown): string {
  return CREATURE_RANKS[String(rank)] || "";
}

export function describeSource(source: ItemSource): string {
  if (source.type === "more-drops" && source.count === 1) {
    return "…and 1 more creature";
  }
  if (source.type === "more-drops") {
    return "…and " + source.count + " more creatures";
  }
  if (source.type === "world-drop") {
    return "World drop (" + source.count + " creatures can drop it)";
  }
  if (source.type === "object") {
    return "Found in " + String(source.name) + joinDetails([source.zone]);
  }
  if (source.type === "craft") {
    return "Crafted: " + String(source.profession) + patternText(source.learning as CraftLearning | undefined);
  }
  if (source.type === "owned" && source.holder) {
    return "On " + source.holder + ", in the " + String(source.place) + ": mail it";
  }
  if (source.type === "owned") {
    return "You have it, in your " + String(source.place);
  }
  return "Unknown source";
}

function levelText(item: Item, snapshot: Snapshot, prefix: string): string {
  const level = itemUsableLevel(item, snapshot, state);
  if (isLevelEstimated(item, snapshot, state)) {
    return "about " + prefix + level;
  }
  return prefix + level;
}

function statAmount(statKey: string, amount: number): string {
  if (isPercentStat(statKey)) {
    return amount + "% " + statLabel(statKey);
  }
  return amount + " " + statLabel(statKey);
}

function differenceText(difference: number): string {
  if (difference > 0) {
    return " (+" + difference + ")";
  }
  if (difference < 0) {
    return " (" + difference + ")";
  }
  return "";
}

function differenceClass(difference: number): string {
  if (difference > 0) {
    return "tooltip-better";
  }
  if (difference < 0) {
    return "tooltip-worse";
  }
  return "";
}

function weaponDamagePerSecond(item: Item | undefined): number {
  if (item && item.weapon) {
    return item.weapon.damagePerSecond;
  }
  return 0;
}

function summedStats(wornItems: WornItem[]): Stats {
  const totals: Stats = {};
  for (const worn of wornItems) {
    for (const statKey of Object.keys(worn.item.stats || {})) {
      totals[statKey] = (totals[statKey] || 0) + worn.item.stats[statKey];
    }
  }
  return totals;
}

function rateText(perMinute: number): string {
  if (perMinute === 1) {
    return "about once a minute";
  }
  return "about " + perMinute + " times a minute";
}

function cooldownText(seconds: number): string {
  if (seconds >= 60) {
    return "every " + Math.round(seconds / 6) / 10 + " min";
  }
  return "every " + seconds + " sec";
}

function effectDetail(effect: CountedEffect, value: EffectValue): string {
  if (value.perMinute === null && effect.everySeconds === undefined) {
    return "";
  }
  const what: string[] = [];
  for (const buff of effect.buffs || []) {
    what.push(statAmount(buff.stat, buff.amount) + " for " + buff.seconds + " sec");
  }
  if (effect.damage !== undefined) {
    what.push(effect.damage + " damage");
  }
  if (effect.mana !== undefined) {
    what.push(effect.mana + " mana");
  }
  if (effect.everySeconds !== undefined) {
    return " (" + what.concat([cooldownText(effect.everySeconds)]).join(", ") + ")";
  }
  return " (" + what.concat([rateText(value.perMinute as number)]).join(", ") + ")";
}

export function effectNote(item: Item, text: string, mainHand: Swing): string {
  const effect = countedEffects(item)[text];
  if (effect === undefined) {
    return " — not counted";
  }
  if (effect.inStats) {
    return " — counted in the stats above";
  }
  const value = effectValue(effect, item, mainHand);
  const parts: string[] = [];
  for (const statKey of Object.keys(value.stats)) {
    parts.push("+" + statAmount(statKey, value.stats[statKey]));
  }
  if (value.damagePerSecond > 0) {
    parts.push("+" + value.damagePerSecond + " damage per second");
  }
  if (parts.length === 0) {
    return " — not counted";
  }
  return " — counted as " + parts.join(", ") + effectDetail(effect, value);
}

function effectLines(item: Item, mainHand: Swing): TooltipLine[] {
  return (item.effects || []).map(function effectLine(text) {
    return { className: "tooltip-effect", text: text + effectNote(item, text, mainHand) };
  });
}

function enchantNote(enchantId: number): string {
  if (enchantIsCounted(enchantId)) {
    return " — counted in the stats above";
  }
  return " — not counted";
}

function enchantLines(item: Item): TooltipLine[] {
  if (!item.enchantId) {
    return [];
  }
  return [{ className: "tooltip-enchant", text: "Enchanted: " + enchantText(item.enchantId) + enchantNote(item.enchantId) }];
}

export function itemTooltip(item: Item, slotLabel: string, mainHand: Swing): Tooltip {
  const lines: TooltipLine[] = [];
  if (item.weapon) {
    lines.push({ className: "", text: item.weapon.damagePerSecond.toFixed(1) + " damage per second" });
  }
  for (const statKey of Object.keys(item.stats || {})) {
    lines.push({ className: "", text: "+" + item.stats[statKey] + " " + statLabel(statKey) });
  }
  lines.push(...effectLines(item, mainHand), ...enchantLines(item));
  return { title: item.name, titleClass: qualityClass(item.quality), subtitle: withItemType(slotLabel, item), lines: lines };
}

export function comparisonTooltip(slotDefinition: SlotDefinition, snapshot: Snapshot, character: Character, candidate: Candidate): Tooltip {
  const upgradeItem = candidate.item;
  let subtitle = withItemType(slotDefinition.label, upgradeItem);
  if (itemUsableLevel(upgradeItem, snapshot, state) > snapshot.level) {
    subtitle += " · " + levelText(upgradeItem, snapshot, "level ");
  }
  const lines: TooltipLine[] = [];
  const currentStats = summedStats(replacedItems(slotDefinition, snapshot, upgradeItem));
  const upgradeStats = upgradeItem.stats || {};
  const newDamage = weaponDamagePerSecond(upgradeItem);
  if (newDamage > 0) {
    const damageDifference = Math.round((newDamage - weaponDamagePerSecond(snapshot.equipment[slotDefinition.key])) * 10) / 10;
    let damageClass = differenceClass(damageDifference);
    let damageText = newDamage.toFixed(1) + " damage per second" + differenceText(damageDifference);
    if (weaponDamageWeight(upgradeItem, characterWeights(character, snapshot), slotDefinition.key) <= 0) {
      damageClass = "tooltip-irrelevant";
      damageText += ", not used by your spec";
    }
    lines.push({ className: damageClass, text: damageText });
  }
  for (const statKey of Object.keys(upgradeStats)) {
    const difference = upgradeStats[statKey] - (currentStats[statKey] || 0);
    lines.push({ className: differenceClass(difference), text: "+" + upgradeStats[statKey] + " " + statLabel(statKey) + differenceText(difference) });
  }
  for (const statKey of Object.keys(currentStats)) {
    if (upgradeStats[statKey] === undefined) {
      lines.push({ className: "tooltip-worse", text: "−" + currentStats[statKey] + " " + statLabel(statKey) + " (lost)" });
    }
  }
  lines.push(...effectLines(upgradeItem, mainHandSwing(snapshot)), ...enchantLines(upgradeItem));
  return { title: upgradeItem.name, titleClass: qualityClass(upgradeItem.quality), subtitle: subtitle, lines: lines };
}

function availableText(candidate: Candidate, snapshot: Snapshot): string {
  if (candidate.availableLevel <= snapshot.level) {
    return "usable now";
  }
  if (candidate.availableLevel > itemUsableLevel(candidate.item, snapshot, state)) {
    return "from level " + candidate.availableLevel;
  }
  return levelText(candidate.item, snapshot, "level ");
}

export function optionSubtitle(candidate: Candidate, snapshot: Snapshot): string {
  const itemType = itemTypeText(candidate.item);
  if (itemType === "") {
    return availableText(candidate, snapshot);
  }
  return itemType + " · " + availableText(candidate, snapshot);
}

export type OptionKind = "best" | "quicker" | "onTheWay" | "offPath";

export interface GainView {
  share: string;
  amount: string;
  className: string;
}

function gainShare(candidate: Candidate, character: Character, slotDefinition: SlotDefinition): number {
  const snapshot = snapshotOf(character) as Snapshot;
  const baseline = shareBaseline(slotDefinition, snapshot, isTwoHanded(candidate.item), characterWeights(character, snapshot));
  return slotShare(candidate.gain, baseline) * 100;
}

export function gainView(candidate: Candidate, character: Character, slotDefinition: SlotDefinition): GainView {
  const unit = specPreset(activeSpec(character, snapshotOf(character) as Snapshot)).unit;
  if (candidate.gain > 0) {
    return { share: "+" + Math.round(gainShare(candidate, character, slotDefinition)) + "%", amount: "+" + candidate.gain + " " + unit, className: "upgrade-gain gain-positive" };
  }
  if (candidate.gain < 0) {
    return { share: "", amount: candidate.gain + " " + unit, className: "upgrade-gain gain-negative" };
  }
  return { share: "", amount: "±0", className: "upgrade-gain" };
}

export function slotGainBadge(candidate: Candidate, character: Character, slotDefinition: SlotDefinition): string {
  if (candidate.gain <= 0) {
    return "";
  }
  return "+" + Math.max(1, Math.round(gainShare(candidate, character, slotDefinition))) + "%";
}

function questLogBadge(candidate: Candidate): { className: string; text: string } | null {
  if (candidate.inQuestLog) {
    return { className: "route-badge tier-grey", text: "In your quest log" };
  }
  return null;
}

export function routeBadge(candidate: Candidate, factionType: string): { className: string; text: string } | null {
  const leg = candidate.routeLeg;
  if (leg === null) {
    return questLogBadge(candidate);
  }
  if (leg.anywhere) {
    return { className: "route-badge tier-grey", text: "Dungeon: " + leg.zone + ", from level " + leg.fromLevel };
  }
  let tierClass = "tier-grey";
  const zone = pathPlace(leg.zone, factionType);
  if (zone !== null) {
    tierClass = tierColor(zone.tier);
  }
  return { className: "route-badge " + tierClass, text: "On your path: " + leg.zone + " (" + leg.fromLevel + "–" + leg.toLevel + ")" };
}

function questOrDropPlace(item: Item, snapshot: Snapshot, character: Character): string | null {
  for (const source of questsThenDrops(obtainableSources(item, snapshot, character, state))) {
    const dungeon = dungeonOfSource(source);
    if (dungeon !== null) {
      return dungeon.name;
    }
    if (source.zone) {
      return source.zone;
    }
  }
  return null;
}

export function setBreakText(item: Item, slotDefinition: SlotDefinition, snapshot: Snapshot, character: Character): string {
  const broken = setBreakOf(item, slotDefinition, snapshot, characterWeights(character, snapshot));
  if (broken === null) {
    return "";
  }
  return "Breaks " + broken.name + " (" + broken.worn + " worn)";
}

export function missingReputationText(item: Item, snapshot: Snapshot, problem: ReachProblem | null): string {
  if (meetsReputation(item, snapshot, state) || (problem !== null && problem.kind === "reputation")) {
    return "";
  }
  return reputationRequirementText(item, snapshot, state);
}

function professionNeedText(profession: string, level: number): string {
  if (level > 1) {
    return "Needs " + profession + " " + level;
  }
  return "Needs " + profession;
}

export function weaponTrainingText(item: Item, snapshot: Snapshot): string {
  const skill = untrainedWeaponSkill(item, snapshot);
  if (skill === null) {
    return "";
  }
  return "Train " + skill.name + " first";
}

export function reachNote(problem: ReachProblem | null, item: Item, snapshot: Snapshot): string {
  if (problem === null) {
    return "";
  }
  if (problem.kind === "reputation") {
    return reputationRequirementText(item, snapshot, state);
  }
  if (problem.kind === "skipped") {
    return "Only from " + problem.dungeons.join(" and ") + ", which you skipped";
  }
  if (problem.kind === "profession") {
    return professionNeedText(problem.profession, problem.level);
  }
  if (problem.kind === "source-reputation") {
    return reputationNeedText(problem.factionId, problem.tier, snapshot);
  }
  if (problem.kind === "pattern") {
    return "Needs " + craftingItem(problem.itemId).name;
  }
  if (problem.kind === "no-source") {
    return "No longer obtainable";
  }
  if (problem.kind === "not-dungeon") {
    return "Not from a dungeon";
  }
  return "Not on your path";
}

function offPathPlaceText(item: Item, snapshot: Snapshot, character: Character): string | null {
  const place = questOrDropPlace(item, snapshot, character);
  if (place === null) {
    return null;
  }
  const isPlaceOnPath = routeLegs(character, snapshot).some(function isThisPlace(leg) {
    return leg.zone === place;
  });
  if (isPlaceOnPath) {
    return "You leave " + place + " before you can get it";
  }
  return place + " isn't on your path";
}

export function isBoughtForItsSuffix(problem: ReachProblem | null, item: Item, character: Character): boolean {
  const anySuffix = itemById(item.id);
  return problem !== null && problem.kind !== "reputation" && item.suffix !== undefined && anySuffix !== null && isBuyableOnAuctionHouse(anySuffix, character, state);
}

export function reachProblemText(problem: ReachProblem | null, item: Item, snapshot: Snapshot, character: Character): string {
  if (isBoughtForItsSuffix(problem, item, character)) {
    return "Buy it on the auction house";
  }
  if (problem !== null && problem.kind === "off-path") {
    const placeText = offPathPlaceText(item, snapshot, character);
    if (placeText !== null) {
      return placeText;
    }
  }
  return reachNote(problem, item, snapshot);
}

export function offPathProblem(item: Item, snapshot: Snapshot, character: Character): ReachProblem {
  const problem = reachProblem(item, snapshot, character, state);
  if (problem === null) {
    return { kind: "off-path" };
  }
  return problem;
}

export function offPathText(item: Item, snapshot: Snapshot, character: Character): string {
  return reachProblemText(offPathProblem(item, snapshot, character), item, snapshot, character);
}

function selectedSideLetter(): string {
  const player = selectedPlayer();
  if (player === null) {
    return "";
  }
  return factionLetterOf(player.snapshot.factionType);
}

export function sourcePlace(source: ItemSource): PlaceOnMap | null {
  if (source.type === "quest") {
    if (state.questie === null || !state.questie.reader || source.questId === undefined) {
      return null;
    }
    const starter = questStarterFor(state.questie, source.questId, selectedSideLetter());
    if (starter === null || !starter.zone) {
      return null;
    }
    const place = placeForSource(starter);
    return { zone: place.zone, x: place.x, y: place.y, caption: "Quest giver " + starter.name + ", " + place.caption };
  }
  if (source.type === "vendor" || source.type === "drop" || source.type === "object") {
    return placeForSource(source as unknown as { zone: string; x: number | null; y: number | null });
  }
  return null;
}

export interface RowPrice {
  key: string;
  label: string;
  copper: number | null;
  note: string;
  title: string;
}

function auctionPrice(item: Item, gain: number, unit: string): RowPrice | null {
  const price = unitCost(state.tsm, item.id);
  if (price === null || !isListed(state.tsm, item.id)) {
    return null;
  }
  if (item.suffix) {
    return { key: "auction", label: "AH", copper: price, note: "any suffix", title: "One auction house price for every suffix" };
  }
  let title = "";
  if (gain > 0) {
    title = "About " + formatMoney(Math.round(price / gain)) + " per " + unit;
  }
  return { key: "auction", label: "AH", copper: price, note: "", title: title };
}

interface MaterialsPrice {
  copper: number | null;
  note: string;
  title: string;
}

function materialsPrice(cost: { total: number; missing: number }): MaterialsPrice {
  if (cost.total === 0 && cost.missing > 0) {
    return { copper: null, note: "no prices yet", title: "None of its materials has a price yet" };
  }
  if (cost.missing > 0) {
    return { copper: cost.total, note: "+ unpriced", title: "Some materials have no price yet" };
  }
  return { copper: cost.total, note: "", title: "What its materials cost" };
}

function withLearningPrice(copper: number | null, craftSource: CraftSource): number | null {
  if (copper === null) {
    return null;
  }
  return copper + learningPrice(craftSource);
}

function craftPrice(craftSource: CraftSource, snapshot: Snapshot): RowPrice {
  const materials = materialsPrice(averageMaterialCost(craftSource, snapshot, state));
  const learning = craftSource.learning;
  return { key: "craft", label: "Craft", copper: withLearningPrice(materials.copper, craftSource), note: [materials.note, favorNote(learning)].filter(Boolean).join(" "), title: materials.title + learningTitle(learning) };
}

export function patternReputationText(craftSource: CraftSource | null, snapshot: Snapshot): string {
  if (craftSource === null) {
    return "";
  }
  const need = unmetLearningReputation(craftSource, snapshot);
  if (need === null) {
    return "";
  }
  return "Pattern: " + reputationNeedText(need.factionId, need.tier, snapshot);
}

export function rowPrices(item: Item, craftSource: CraftSource | null, snapshot: Snapshot, gain: number, unit: string, questMaterials: number | null): RowPrice[] {
  const prices: RowPrice[] = [];
  if (state.tsm === null) {
    return prices;
  }
  const auction = auctionPrice(item, gain, unit);
  if (auction !== null) {
    prices.push(auction);
  }
  if (craftSource !== null) {
    prices.push(craftPrice(craftSource, snapshot));
  }
  if (questMaterials !== null) {
    prices.push({ key: "quest", label: "Mats", copper: questMaterials, note: "", title: "What the items the quest asks for cost" });
  }
  return prices;
}

export function goldShortOf(item: Item, snapshot: Snapshot, character: Character): number | null {
  if (typeof snapshot.money !== "number") {
    return null;
  }
  const cost = cheapestCost(item, snapshot, character, state);
  if (cost === null || cost <= snapshot.money) {
    return null;
  }
  return snapshot.money;
}

export function auctionOnlyText(item: Item, snapshot: Snapshot, character: Character): string {
  if (obtainableSources(item, snapshot, character, state).length > 0 || !isBuyableOnAuctionHouse(item, character, state)) {
    return "";
  }
  const price = priceFor(state.tsm, item.id);
  if (price === null) {
    return "";
  }
  return "Buy it on the auction house (" + price.listed + " listed)";
}
