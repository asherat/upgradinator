import { listedCharacters } from "../state.ts";
import type { Character } from "../types.ts";

export interface CharacterOption {
  slug: string;
  name: string;
}

export function characterOptions(): CharacterOption[] {
  return listedCharacters().map(function optionOf(character) {
    return { slug: character.slug, name: character.displayName };
  });
}

export function nameOf(character: Character | null): string {
  if (character === null) {
    return "";
  }
  return character.displayName;
}
