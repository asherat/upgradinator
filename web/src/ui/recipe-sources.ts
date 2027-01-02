import { toRaw } from "vue";
import "../legacy.ts";
import { craftingItem } from "../crafting-plan.ts";
import { isTaughtByTrainer, patternOf, rankBookOf, rankQuestOf, rankTrainerIds, recipeTrainerIds } from "../profession-recipes.ts";
import { patternReputation, reputationNeedText, unmetReputation } from "../reputations.ts";
import { crafterReputations, ownFactionLetter } from "./price-scope.ts";
import type { Holding, Recipe } from "../crafting-plan.ts";
import type { MailedPattern } from "../profession-tallies.ts";
import { placeLabel } from "./inventory-text.ts";
import { coordinatesText, placeForSource } from "./map-popover.ts";
import { WOWHEAD_URL, isVendorSourceFor } from "../prices.ts";
import { isDropOfOwnSide } from "../sources.ts";
import { state } from "../state.ts";
import { trainersById } from "../questie.ts";
import type { Trainer } from "../questie.ts";
import type { ItemSource, RankQuest } from "../types.ts";
import { hasMap, mapTargetAttributes } from "./map-target.ts";
import type { MapAttributes } from "./map-target.ts";

const RECIPE_SOURCES_SHOWN = 2;

function teachingSources(itemId: number): ItemSource[] {
  if (state.questie === null || !state.questie.items[itemId]) {
    return [];
  }
  const letter = ownFactionLetter();
  return state.questie.items[itemId].sources.filter(function teachesOwnSide(source) {
    return !isDropOfOwnSide(source, letter) && (source.type !== "vendor" || isVendorSourceFor(source, letter));
  });
}

interface RecipeSourceLine {
  key: number;
  prefix: string;
  npcUrl: string;
  npcName: string;
  suffix: string;
  coordinates: string;
  mapAttributes: MapAttributes;
  classes: string;
  tabIndex: number | undefined;
}

function placedOnMap(line: RecipeSourceLine, attributes: MapAttributes): RecipeSourceLine {
  line.mapAttributes = attributes;
  if (hasMap(attributes)) {
    line.classes = "recipe-source-line has-map";
    line.tabIndex = 0;
  }
  return line;
}

function lineAt(line: RecipeSourceLine, source: { zone: string; x: number | null; y: number | null; npc?: string }): RecipeSourceLine {
  const place = placeForSource(source);
  if (place.x !== null && place.y !== null) {
    line.coordinates = " " + coordinatesText(place.x, place.y);
  }
  return placedOnMap(line, mapTargetAttributes(place.zone, place.x, place.y, place.caption));
}

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function labelled(label: string, text: string): string {
  if (label === "") {
    return capitalized(text);
  }
  return label + ": " + text;
}

function recipeSourceText(label: string, source: ItemSource): string {
  if (source.type === "world-drop") {
    return labelled(label, "world drop");
  }
  return labelled(label, "found in " + String(source.name) + " in " + source.zone);
}

function hasKnownPlace(source: ItemSource): boolean {
  return source.type === "world-drop" || Boolean(source.zone);
}

function creatureVerb(source: ItemSource): string {
  if (source.type === "vendor") {
    return "sold by ";
  }
  if (!source.npc) {
    return "drops in ";
  }
  return "drops from ";
}

function sourceLine(teachingName: string, source: ItemSource, index: number): RecipeSourceLine {
  const line: RecipeSourceLine = { key: index, prefix: "", npcUrl: "", npcName: "", suffix: "", coordinates: "", mapAttributes: {}, classes: "recipe-source-line", tabIndex: undefined };
  if (source.type === "vendor" || source.type === "drop") {
    line.prefix = labelled(teachingName, creatureVerb(source));
    line.npcUrl = WOWHEAD_URL + "npc=" + source.npcId;
    line.npcName = source.npc || String(source.zone);
    if (source.npc) {
      line.suffix = " in " + source.zone;
    }
  } else {
    line.prefix = recipeSourceText(teachingName, source);
  }
  return lineAt(line, source as unknown as { zone: string; x: number | null; y: number | null });
}

export interface RecipeSourceView {
  text: string;
  lines: RecipeSourceLine[];
}

function professionTrainer(profession: string): string {
  if ("AEIOU".indexOf(profession.charAt(0)) !== -1) {
    return "an " + profession + " trainer";
  }
  return "a " + profession + " trainer";
}

function anyTrainer(profession: string): RecipeSourceView {
  return { text: "Any " + profession + " trainer", lines: [] };
}

export function recipeSource(recipe: Recipe, namesThePattern: boolean): RecipeSourceView {
  const pattern = patternOf(recipe);
  if (pattern === null && isTaughtByTrainer(recipe)) {
    return { text: "Learned from " + professionTrainer(recipe.profession) + ".", lines: [] };
  }
  if (pattern === null) {
    return { text: "No trainer teaches it, and no pattern for it is known.", lines: [] };
  }
  let label = "";
  if (namesThePattern) {
    label = craftingItem(pattern).name;
  }
  return teachingItemSource(pattern, label);
}

export function vendorPatternSource(recipe: Recipe, patternId: number): RecipeSourceView {
  const source = recipeSource(recipe, false);
  const standings = { reputations: crafterReputations() };
  const unmet = unmetReputation(patternReputation(patternId), standings);
  if (unmet === null) {
    return source;
  }
  return { text: reputationNeedText(unmet.factionId, unmet.tier, standings), lines: source.lines };
}

function teachingItemSource(itemId: number, label: string): RecipeSourceView {
  const sources = teachingSources(itemId).filter(hasKnownPlace);
  if (sources.length === 0) {
    return { text: labelled(label, "source unknown, check the auction house"), lines: [] };
  }
  return {
    text: "",
    lines: sources.slice(0, RECIPE_SOURCES_SHOWN).map(function lineFor(source, index) {
      return sourceLine(label, source, index);
    })
  };
}

function trainersToVisit(npcIds: number[]): Trainer[] {
  if (state.questie === null) {
    return [];
  }
  const letter = ownFactionLetter();
  const ownSide: Trainer[] = [];
  const bothSides: Trainer[] = [];
  for (const trainer of trainersById(toRaw(state.questie), npcIds)) {
    if (trainer.friendlyTo === letter) {
      ownSide.push(trainer);
    } else if (trainer.friendlyTo === "" || trainer.friendlyTo.indexOf(letter) !== -1) {
      bothSides.push(trainer);
    }
  }
  if (ownSide.length > 0) {
    return ownSide;
  }
  return bothSides;
}

function titlePrefix(title: string): string {
  if (title === "") {
    return "";
  }
  return title + ": ";
}

function inZone(zone: string): string {
  if (zone === "") {
    return "";
  }
  return " in " + zone;
}

function trainerLine(trainer: Trainer, index: number): RecipeSourceLine {
  const line: RecipeSourceLine = { key: index, prefix: titlePrefix(trainer.title), npcUrl: WOWHEAD_URL + "npc=" + trainer.npcId, npcName: trainer.name, suffix: inZone(trainer.zone), coordinates: "", mapAttributes: {}, classes: "recipe-source-line", tabIndex: undefined };
  return lineAt(line, { zone: trainer.zone, x: trainer.x, y: trainer.y, npc: trainer.name });
}

function trainerLinesOr(trainers: Trainer[], fallback: string): RecipeSourceView {
  if (trainers.length === 0) {
    return { text: fallback, lines: [] };
  }
  return { text: "", lines: trainers.slice(0, RECIPE_SOURCES_SHOWN).map(trainerLine) };
}

function npcIdOf(trainer: Trainer): number {
  return trainer.npcId;
}

export function visitableTrainerIds(recipeId: number): number[] | null {
  const npcIds = recipeTrainerIds(recipeId);
  if (npcIds === null) {
    return null;
  }
  return trainersToVisit(npcIds).map(npcIdOf);
}

function rankTrainersFirst(npcIds: number[], rankNpcIds: number[]): number[] {
  const first = rankNpcIds.filter(function teachesRecipe(npcId) {
    return npcIds.indexOf(npcId) !== -1;
  });
  return Array.from(new Set(first.concat(npcIds)));
}

export function recipeTrainerSource(profession: string, rankName: string, npcIds: number[] | null): RecipeSourceView {
  if (npcIds === null) {
    return anyTrainer(profession);
  }
  return trainerLinesOr(trainersToVisit(rankTrainersFirst(npcIds, rankTrainerIds(profession, rankName))), capitalized(professionTrainer(profession) + " who teaches it"));
}

function heldBookPlace(holding: Holding, crafterName: string): string {
  if (holding.character === crafterName) {
    return "in your " + placeLabel(holding.place);
  }
  return holding.character + " mails it to you";
}

export function heldBookSource(heldBook: MailedPattern, crafterName: string): RecipeSourceView {
  return { text: craftingItem(heldBook.itemId).name + " — " + heldBookPlace(heldBook.holding, crafterName), lines: [] };
}

function rankQuestSource(quest: RankQuest): RecipeSourceView {
  const source = trainerLinesOr(trainersToVisit(quest.giverIds), "The quest " + quest.name);
  for (const line of source.lines) {
    line.prefix = quest.name + ", from ";
  }
  return source;
}

export function trainerSource(profession: string, rankName: string): RecipeSourceView {
  const book = rankBookOf(profession, rankName);
  if (book !== null) {
    return teachingItemSource(book, craftingItem(book).name);
  }
  const quest = rankQuestOf(profession, rankName);
  if (quest !== null) {
    return rankQuestSource(quest);
  }
  const npcIds = rankTrainerIds(profession, rankName);
  if (npcIds.length === 0) {
    return anyTrainer(profession);
  }
  return trainerLinesOr(trainersToVisit(npcIds), "A trainer who teaches " + rankName + " " + profession);
}
