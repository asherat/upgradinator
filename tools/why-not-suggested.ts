import "../tests/helpers/globals.ts";
import { readWowFolder, useFolderScope } from "../web/src/folder-data.ts";
import { formatMoney } from "../web/src/prices.ts";
import { isRouteActive } from "../web/src/route.ts";
import { activeSpec, canUseItem, gainsInEverySlot, isWorthwhileGain, isWorthwhileOnPath, itemScore, slotShare, specLabel, suitsSpec, talentSpecsOf, weightsForSpec } from "../web/src/scoring.ts";
import type { SlotGain } from "../web/src/scoring.ts";
import { gearQuestieItemIds, gearQuestieQuestIds, itemsInGame } from "../web/src/item-catalog.ts";
import { itemUsableLevel } from "../web/src/item-levels.ts";
import { ownedItems } from "../web/src/enchants.ts";
import { completedQuests, questieQuest } from "../web/src/quest-access.ts";
import { isReputationWithinReach, reputationRequirementText } from "../web/src/reputations.ts";
import { cheapestCost } from "../web/src/source-costs.ts";
import { earliestSourceLevel, hasKnownSource, isWithinGoldLimit, obtainableSources, onlySkippedDungeons, sourcesForCharacter } from "../web/src/sources.ts";
import { listedCharacters, loadState, selectedPlayerScope, state } from "../web/src/state.ts";
import { candidateVerdict, rankEverySlot, rankedCandidatesForSlot, routeAvailability, weaponPartners } from "../web/src/upgrades.ts";
import type { Candidate, Character, FolderData, Item, ItemScan, ItemSource, SlotDefinition, Snapshot, UpgradeOptions, Weights } from "../web/src/types.ts";
import { readFromLocalFolder, runDataScripts } from "./local-wow-folder.ts";

interface Player {
  character: Character;
  snapshot: Snapshot;
}

interface Pick {
  role: string;
  candidate: Candidate;
}

const USAGE = "Usage: node tools/why-not-suggested.ts \"<WoW folder>\" <item id or name> [class or character name]";
const DATA_SCRIPTS = ["items.js", "item-scan.js", "later-items.js", "item-effects.js", "item-limits.js", "enchants.js", "quests.js", "race-bits.js", "recipes.js", "crafting-items.js", "recipe-levels.js", "training-costs.js", "favor-items.js", "vendor-stock.js", "vendor-reputations.js", "reputations.js", "zones.js", "npc-zones.js"];
const LOOKAHEADS = [3, 10];
const PAGE_LOOKAHEAD = 3;
const TOP_CANDIDATES = 3;
const LISTED_MATCHES = 15;

function yesNo(value: boolean): string {
  if (value) {
    return "yes";
  }
  return "NO";
}

function listOrNone(values: string[], separator: string): string {
  if (values.length === 0) {
    return "none";
  }
  return values.join(separator);
}

function percent(share: number): string {
  return (100 * share).toFixed(1) + "%";
}

function money(copper: number | null): string {
  if (copper === null) {
    return "no price";
  }
  return formatMoney(Math.round(copper));
}

function describeSource(source: ItemSource): string {
  const parts: string[] = [source.type];
  for (const name of [source.quest, source.npc, source.name, source.place]) {
    if (typeof name === "string" && name !== "") {
      parts.push("\"" + name + "\"");
    }
  }
  if (source.zone) {
    parts.push("in " + source.zone);
  }
  if (source.level) {
    parts.push("level " + source.level);
  }
  if (source.elite) {
    parts.push("elite");
  }
  if (source.count) {
    parts.push(source.count + " creatures");
  }
  return parts.join(" ");
}

function sourceList(sources: ItemSource[]): string {
  return listOrNone(sources.map(describeSource), "; ");
}

function listedQuestIdsOf(item: Item): number[] {
  const questIds: number[] = [];
  for (const source of item.sources || []) {
    if (source.type === "quest" && source.questId !== undefined) {
      questIds.push(source.questId);
    }
  }
  return questIds;
}

function questIdsOf(item: Item, folder: FolderData): number[] {
  const questIds = new Set<number>(listedQuestIdsOf(item));
  if (folder.questie !== null && folder.questie.items[item.id]) {
    for (const quest of folder.questie.items[item.id].quests) {
      questIds.add(quest.id);
    }
  }
  return Array.from(questIds);
}

function doneQuestsText(item: Item, snapshot: Snapshot, folder: FolderData): string {
  const done = completedQuests(snapshot);
  const doneIds = questIdsOf(item, folder).filter(function isDone(questId) {
    return done.has(questId);
  });
  return listOrNone(doneIds.map(String), ", ");
}

function questsQuestieLacksText(item: Item, folder: FolderData): string {
  if (folder.questie === null) {
    return "";
  }
  const lacking = listedQuestIdsOf(item).filter(function isLacking(questId) {
    return questieQuest(questId, folder) === null;
  });
  return " | quests QuestieDB lacks: " + listOrNone(lacking.map(String), ", ");
}

function goldLimitText(character: Character): string {
  if (character.maxGoldPerUpgrade === undefined || character.maxGoldPerUpgrade === null) {
    return "none";
  }
  return character.maxGoldPerUpgrade + "g";
}

function wornText(snapshot: Snapshot, slotKey: string, weights: Weights): string {
  const worn = snapshot.equipment[slotKey];
  if (!worn) {
    return "nothing";
  }
  return worn.name + " (" + itemScore(worn, weights, slotKey).toFixed(1) + ")";
}

function slotGainLine(snapshot: Snapshot, slot: SlotGain, weights: Weights): string {
  const key = slot.slotDefinition.key;
  return "  " + key + " wears " + wornText(snapshot, key, weights) + ": gain " + slot.gain.toFixed(1) + " = " + percent(slotShare(slot.gain, slot.baseline)) + " of the slot; 5% bar " + yesNo(isWorthwhileGain(slot.gain, slot.baseline)) + "; 2.5% \"On your way\" bar (path only) " + yesNo(isWorthwhileOnPath(slot.gain, slot.baseline));
}

function candidateText(candidate: Candidate): string {
  return candidate.item.name + " +" + candidate.gain + " @" + candidate.availableLevel;
}

function placeText(item: Item, ranked: Candidate[], verdict: Candidate | string): string {
  const position = ranked.findIndex(function isItem(candidate) {
    return candidate.item.id === item.id;
  });
  if (position !== -1) {
    return "#" + (position + 1);
  }
  if (typeof verdict === "string") {
    return "not ranked (" + verdict + ")";
  }
  return "not ranked";
}

function rankLine(item: Item, player: Player, slotDefinition: SlotDefinition, lookahead: number): string {
  const ranked = rankedCandidatesForSlot(slotDefinition, player.snapshot, player.character, lookahead, state);
  const verdict = candidateVerdict(slotDefinition, item, player.snapshot, player.character, lookahead, state);
  return "  look-ahead " + lookahead + ", " + slotDefinition.key + ": " + placeText(item, ranked, verdict) + " of " + ranked.length + "; top " + ranked.slice(0, TOP_CANDIDATES).map(candidateText).join(", ");
}

function picksOf(options: UpgradeOptions): Pick[] {
  const picks: Pick[] = [{ role: "best", candidate: options.best }];
  if (options.quicker !== null) {
    picks.push({ role: "quicker", candidate: options.quicker });
  }
  if (options.onTheWay !== null) {
    picks.push({ role: "on your way", candidate: options.onTheWay });
  }
  return picks;
}

function optionsLine(item: Item, options: UpgradeOptions): string {
  const picks = picksOf(options);
  let line = "  " + options.slotDefinition.key + ": " + picks.map(function pickText(pick) {
    return pick.role + " " + candidateText(pick.candidate);
  }).join(", ");
  for (const pick of picks) {
    if (pick.candidate.item.id === item.id) {
      line += "  <- this item, as " + pick.role;
    }
  }
  return line;
}

function suggestionLines(item: Item, slots: SlotDefinition[], player: Player): string[] {
  const ranking = rankEverySlot(player.snapshot, player.character, PAGE_LOOKAHEAD, state);
  const lines: string[] = [];
  for (const slotDefinition of slots) {
    const options = ranking.optionsBySlot[slotDefinition.key];
    if (options) {
      lines.push(optionsLine(item, options));
    }
  }
  if (lines.length === 0) {
    return ["  nothing suggested for these slots"];
  }
  return lines;
}

function specLines(item: Item, player: Player, specKey: string): string[] {
  const weights = weightsForSpec(player.character, player.snapshot, specKey);
  const gains = gainsInEverySlot(item, player.snapshot, weights, ownedItems(item, player.snapshot, player.character, state), weaponPartners(player.character, player.snapshot, specKey, PAGE_LOOKAHEAD, state));
  const slots = gains.map(function slotOf(slot) { return slot.slotDefinition; });
  const lines = ["Spec " + specLabel(specKey) + ": suits spec " + yesNo(suitsSpec(item, specKey, player.snapshot, state))];
  for (const slot of gains) {
    lines.push(slotGainLine(player.snapshot, slot, weights));
  }
  for (const lookahead of LOOKAHEADS) {
    for (const slotDefinition of slots) {
      lines.push(rankLine(item, player, slotDefinition, lookahead));
    }
  }
  lines.push(" Suggested on the gear page (look-ahead " + PAGE_LOOKAHEAD + "):");
  lines.push(...suggestionLines(item, slots, player));
  return lines;
}

function everySpecLines(item: Item, player: Player): string[] {
  const savedSpec = player.character.spec;
  const lines: string[] = [];
  try {
    for (const talentSpec of talentSpecsOf(player.snapshot)) {
      player.character.spec = talentSpec;
      lines.push(...specLines(item, player, activeSpec(player.character, player.snapshot)));
    }
  } finally {
    player.character.spec = savedSpec;
  }
  return lines;
}

function routeText(item: Item, player: Player): string {
  const available = routeAvailability(item, player.snapshot, player.character, state);
  let text = "leveling path: none";
  if (isRouteActive(player.character)) {
    text = "leveling path: yes";
  }
  if (available === null) {
    return text + "; route availability: none (off the path)";
  }
  text += "; route availability: level " + available.level;
  if (available.leg !== null && available.leg.zone !== null) {
    text += " in " + available.leg.zone;
  }
  return text;
}

export function whyNotLines(item: Item, player: Player): string[] {
  const snapshot = player.snapshot;
  const character = player.character;
  const cost = cheapestCost(item, snapshot, character, state);
  const reputation = reputationRequirementText(item, snapshot, state) || "no requirement";
  return [
    "== " + character.displayName + ", level " + snapshot.level + " " + snapshot.className + " (" + snapshot.factionType + ", " + snapshot.ruleset + ")",
    "Can use: " + yesNo(canUseItem(item, snapshot, state)) + " | reputation within reach: " + yesNo(isReputationWithinReach(item, snapshot, state)) + " (" + reputation + ") | quests already done: " + doneQuestsText(item, snapshot, state) + questsQuestieLacksText(item, state),
    "Sources: " + sourceList(sourcesForCharacter(item, snapshot, character, state)),
    "Obtainable: " + sourceList(obtainableSources(item, snapshot, character, state)) + " | known source " + yesNo(hasKnownSource(item, snapshot, character, state)) + " | only from skipped dungeons: " + listOrNone(onlySkippedDungeons(item, snapshot, character, state), ", "),
    "Cheapest way " + money(cost) + " | gold limit " + goldLimitText(character) + " | within it " + yesNo(isWithinGoldLimit(cost, character)),
    "Usable from level " + itemUsableLevel(item, snapshot, state) + " | earliest source level " + earliestSourceLevel(item, snapshot, character, state) + " | " + routeText(item, player),
    ...everySpecLines(item, player)
  ];
}

function itemsNamed(items: Item[], query: string): Item[] {
  const wanted = query.toLowerCase();
  const exact = items.filter(function hasName(item) {
    return item.name.toLowerCase() === wanted;
  });
  if (exact.length > 0) {
    return exact;
  }
  return items.filter(function nameContains(item) {
    return item.name.toLowerCase().includes(wanted);
  });
}

function itemText(item: Item): string {
  return item.name + " (" + item.id + ", " + item.slot + ", usable from " + (item.usableLevel || 1) + ")";
}

export function matchingItems(items: Item[], query: string): Item[] {
  if (/^\d+$/.test(query)) {
    const itemId = Number(query);
    return items.filter(function hasId(item) { return item.id === itemId; });
  }
  return itemsNamed(items, query);
}

export function chosenItem(matches: Item[], query: string): Item | null {
  if (matches.length === 1 || (matches.length > 1 && matches[0].name.toLowerCase() === query.toLowerCase())) {
    return matches[0];
  }
  return null;
}

function noItemText(matches: Item[], query: string): string {
  if (matches.length === 0) {
    return "No gear item matches \"" + query + "\".";
  }
  return ["Several items match \"" + query + "\"; give the item ID instead:"].concat(matches.slice(0, LISTED_MATCHES).map(itemText)).join("\n  ");
}

function isWanted(character: Character, snapshot: Snapshot, query: string): boolean {
  if (query === "") {
    return true;
  }
  const wanted = query.toLowerCase();
  const name = character.displayName.toLowerCase();
  return snapshot.className.toLowerCase() === wanted || name === wanted || name.startsWith(wanted + " ");
}

function matchingPlayers(query: string): Player[] {
  const players: Player[] = [];
  for (const character of listedCharacters()) {
    const snapshot = state.snapshots[character.slug];
    if (isWanted(character, snapshot, query)) {
      players.push({ character: character, snapshot: snapshot });
    }
  }
  return players;
}

function characterList(): string {
  return listedCharacters().map(function describe(character) {
    const snapshot = state.snapshots[character.slug];
    return character.displayName + " (" + snapshot.level + " " + snapshot.className + ")";
  }).join(", ");
}

export function inGameLine(item: Item, scan: ItemScan | undefined, laterItemIds: number[] | undefined): string {
  const scanned = itemsInGame([item], scan, undefined).length > 0;
  const canBeHad = itemsInGame([item], undefined, laterItemIds).length > 0;
  return "In game per the last item scan: " + yesNo(scanned) + " | can be had now per the simulator: " + yesNo(canBeHad);
}

async function main(): Promise<void> {
  const wowFolder = process.argv[2];
  const itemQuery = process.argv[3];
  const characterQuery = process.argv[4] || "";
  if (!wowFolder || !itemQuery) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  runDataScripts(DATA_SCRIPTS);
  const allItems = window.FOREVER_ITEMS;
  const matches = matchingItems(allItems, itemQuery);
  const item = chosenItem(matches, itemQuery);
  if (item === null) {
    console.error(noItemText(matches, itemQuery));
    process.exitCode = 1;
    return;
  }
  window.FOREVER_ITEMS = itemsInGame(allItems, window.FOREVER_ITEM_SCAN, window.FOREVER_LATER_ITEMS);
  readFromLocalFolder(wowFolder);
  useFolderScope({ currentPriceScope: selectedPlayerScope, questieItemIds: gearQuestieItemIds, questieQuestIds: gearQuestieQuestIds });
  loadState();
  await readWowFolder(false);
  const players = matchingPlayers(characterQuery);
  if (players.length === 0) {
    console.error("No character matches \"" + characterQuery + "\". Characters: " + characterList());
    process.exitCode = 1;
    return;
  }
  console.log("Item: " + itemText(item));
  console.log(inGameLine(item, window.FOREVER_ITEM_SCAN, window.FOREVER_LATER_ITEMS));
  console.log("Your browser keeps your leveling path, hidden items, skipped dungeons, gold limit and look-ahead; this tool can't see them and uses the defaults: no path, nothing hidden or skipped, no gold limit, look-ahead 3.");
  for (const player of players) {
    state.settings.selectedCharacterSlug = player.character.slug;
    await readWowFolder(false);
    console.log("\n" + whyNotLines(item, player).join("\n"));
  }
}

if (import.meta.main) {
  await main();
}
