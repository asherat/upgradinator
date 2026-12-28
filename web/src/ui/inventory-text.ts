import { PLACE_NAMES } from "../crafting-plan.ts";
import type { TakingLine } from "../crafting-plan.ts";
import type { ItemSource } from "../types.ts";

export function mailedFrom(source: ItemSource): string {
  return source.holder + ", in the " + String(source.place) + ": mail it";
}

export function placeLabel(place: string): string {
  return PLACE_NAMES[place];
}

export function placesText(placeCounts: Record<string, number>): string {
  const places: string[] = [];
  for (const place of Object.keys(placeCounts)) {
    places.push(placeCounts[place] + " in " + PLACE_NAMES[place]);
  }
  return places.join(", ");
}

export function wherePlaced(placeCounts: Record<string, number>, total: number): string {
  const places = Object.keys(placeCounts);
  if (places.length === 1 && placeCounts[places[0]] === total) {
    return "in " + PLACE_NAMES[places[0]];
  }
  return placesText(placeCounts);
}

export function takingPlaces(line: TakingLine): string {
  return line.character + ": " + placesText(line.places);
}
