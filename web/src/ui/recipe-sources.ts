import { toRaw } from "vue";
import "../legacy.ts";
import { craftingItem } from "../crafting-plan.ts";
import { isTaughtByTrainer, patternOf, rankBookOf, rankTrainerIds } from "../profession-recipes.ts";
import { ownFactionLetter } from "./price-scope.ts";
import type { Recipe } from "../crafting-plan.ts";
import { placeForSource } from "./map-popover.ts";
import { WOWHEAD_URL } from "../prices.ts";
import { state } from "../state.ts";
import { trainersById } from "../questie.ts";
import type { Trainer } from "../questie.ts";
import type { ItemSource } from "../types.ts";
import { mapTargetAttributes } from "./map-target.ts";
import type { MapAttributes } from "./map-target.ts";

const RECIPE_SOURCES_SHOWN = 2;

function teachingSources(itemId: number): ItemSource[] {
  if (state.questie === null || !state.questie.items[itemId]) {
    return [];
  }
  const letter = ownFactionLetter();
  const sources: ItemSource[] = [];
  for (const source of state.questie.items[itemId].sources) {
    if (source.type === "vendor" && source.friendlyTo && (source.friendlyTo as string).indexOf(letter) === -1) {
      continue;
    }
    sources.push(source);
  }
  return sources;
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
}

function labelled(label: string, text: string): string {
  if (label === "") {
    return text.charAt(0).toUpperCase() + text.slice(1);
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

function sourceLine(teachingName: string, source: ItemSource, index: number): RecipeSourceLine {
  const line: RecipeSourceLine = { key: index, prefix: "", npcUrl: "", npcName: "", suffix: "", coordinates: "", mapAttributes: {}, classes: "recipe-source-line" };
  if (source.type === "vendor" || source.type === "drop") {
    let verb = "drops from ";
    if (source.type === "vendor") {
      verb = "sold by ";
    }
    line.prefix = labelled(teachingName, verb);
    line.npcUrl = WOWHEAD_URL + "npc=" + source.npcId;
    line.npcName = source.npc as string;
    line.suffix = " in " + source.zone;
  } else {
    line.prefix = recipeSourceText(teachingName, source);
  }
  const place = placeForSource(source as unknown as { zone: string; x: number | null; y: number | null });
  if (place.x !== null && place.y !== null) {
    line.coordinates = " (" + place.x.toFixed(1) + ", " + place.y.toFixed(1) + ")";
  }
  line.mapAttributes = mapTargetAttributes(place.zone, place.x, place.y, place.caption);
  if (line.mapAttributes["data-map-zone"] !== undefined) {
    line.classes = "recipe-source-line has-map";
  }
  return line;
}

export interface RecipeSourceView {
  text: string;
  lines: RecipeSourceLine[];
}

function articleFor(word: string): string {
  if ("AEIOU".indexOf(word.charAt(0)) !== -1) {
    return "an";
  }
  return "a";
}

export function recipeSource(recipe: Recipe, namesThePattern: boolean): RecipeSourceView {
  const pattern = patternOf(recipe);
  if (pattern === null && isTaughtByTrainer(recipe)) {
    return { text: "Learned from " + articleFor(recipe.profession) + " " + recipe.profession + " trainer.", lines: [] };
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
  const line: RecipeSourceLine = { key: index, prefix: titlePrefix(trainer.title), npcUrl: WOWHEAD_URL + "npc=" + trainer.npcId, npcName: trainer.name, suffix: inZone(trainer.zone), coordinates: "", mapAttributes: {}, classes: "recipe-source-line" };
  if (trainer.x !== null && trainer.y !== null) {
    line.coordinates = " (" + trainer.x.toFixed(1) + ", " + trainer.y.toFixed(1) + ")";
  }
  line.mapAttributes = mapTargetAttributes(trainer.zone, trainer.x, trainer.y, trainer.name);
  if (line.mapAttributes["data-map-zone"] !== undefined) {
    line.classes = "recipe-source-line has-map";
  }
  return line;
}

function trainerLines(trainers: Trainer[]): RecipeSourceView {
  return { text: "", lines: trainers.slice(0, RECIPE_SOURCES_SHOWN).map(trainerLine) };
}

function rankTrainersFirst(npcIds: number[], rankNpcIds: number[]): number[] {
  const first = rankNpcIds.filter(function teachesRecipe(npcId) {
    return npcIds.indexOf(npcId) !== -1;
  });
  return first.concat(npcIds.filter(function isNotFirst(npcId) {
    return first.indexOf(npcId) === -1;
  }));
}

export function recipeTrainerSource(profession: string, rankName: string, npcIds: number[] | null): RecipeSourceView {
  if (npcIds === null) {
    return { text: "Any " + profession + " trainer", lines: [] };
  }
  const trainers = trainersToVisit(rankTrainersFirst(npcIds, rankTrainerIds(profession, rankName)));
  if (trainers.length === 0) {
    return { text: labelled("", articleFor(profession) + " " + profession + " trainer who teaches it"), lines: [] };
  }
  return trainerLines(trainers);
}

export function trainerSource(profession: string, rankName: string): RecipeSourceView {
  const book = rankBookOf(profession, rankName);
  if (book !== null) {
    return teachingItemSource(book, craftingItem(book).name);
  }
  const npcIds = rankTrainerIds(profession, rankName);
  if (npcIds.length === 0) {
    return { text: "Any " + profession + " trainer", lines: [] };
  }
  const trainers = trainersToVisit(npcIds);
  if (trainers.length === 0) {
    return { text: "A trainer who teaches " + rankName + " " + profession, lines: [] };
  }
  return trainerLines(trainers);
}
