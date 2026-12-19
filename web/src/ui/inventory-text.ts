import type { TakingLine } from "../crafting-plan.ts";

const PLACE_LABELS: Record<string, string> = { bags: "bags", bank: "bank", mail: "mailbox" };

export function placeLabel(place: string): string {
  return PLACE_LABELS[place];
}

export function placesText(placeCounts: Record<string, number>): string {
  const places: string[] = [];
  for (const place of Object.keys(placeCounts)) {
    places.push(placeCounts[place] + " in " + PLACE_LABELS[place]);
  }
  return places.join(", ");
}

export function wherePlaced(placeCounts: Record<string, number>, total: number): string {
  const places = Object.keys(placeCounts);
  if (places.length === 1 && placeCounts[places[0]] === total) {
    return "in " + PLACE_LABELS[places[0]];
  }
  return placesText(placeCounts);
}

export function takingPlaces(line: TakingLine): string {
  return line.character + ": " + placesText(line.places);
}
