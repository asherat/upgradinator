import type { InventoryCharacter, Supply } from "../crafting-plan.ts";
import { factionLetterOf } from "../prices.ts";
import { barteringRankOf, professionOf, selectedCharacter, selectedPlayer, selectedPlayerScope, snapshotOf, state } from "../state.ts";
import type { Character, PriceScope, Snapshot } from "../types.ts";
import { crafting } from "./crafting-settings.ts";

const ENCHANTING = "Enchanting";

export function scopeKey(ruleset: string, faction: string): string {
  return ruleset + "|" + faction;
}

export function availableScopes(): PriceScope[] {
  const scopes = new Map<string, PriceScope>();
  const known = state.inventory;
  if (known !== null) {
    for (const name of Object.keys(known.characters)) {
      const character = known.characters[name];
      scopes.set(scopeKey(character.ruleset, character.faction), { ruleset: character.ruleset, faction: character.faction });
    }
  }
  for (const character of state.settings.characters) {
    const snapshot = snapshotOf(character);
    if (snapshot && snapshot.ruleset && snapshot.faction) {
      scopes.set(scopeKey(snapshot.ruleset, snapshot.faction), { ruleset: snapshot.ruleset, faction: snapshot.faction });
    }
  }
  return Array.from(scopes.values());
}

export function currentPriceScope(): PriceScope {
  const scopes = availableScopes();
  for (const scope of scopes) {
    if (scopeKey(scope.ruleset, scope.faction) === crafting.list.scope) {
      return scope;
    }
  }
  if (selectedPlayer() !== null) {
    return selectedPlayerScope();
  }
  if (scopes.length > 0) {
    return scopes[0];
  }
  return { ruleset: "", faction: "" };
}

export function ownFactionLetter(): string {
  return factionLetterOf(String(currentPriceScope().faction).toUpperCase());
}

function isScope(scope: PriceScope, ruleset: string, faction: string): boolean {
  return ruleset === scope.ruleset && faction === scope.faction;
}

function isSnapshotInScope(snapshot: Snapshot, scope: PriceScope): boolean {
  return isScope(scope, snapshot.ruleset, snapshot.faction as string);
}

export interface CharacterInScope {
  character: Character;
  snapshot: Snapshot;
}

export function snapshotsInScope(): CharacterInScope[] {
  const scope = currentPriceScope();
  const found: CharacterInScope[] = [];
  for (const character of state.settings.characters) {
    const snapshot = snapshotOf(character);
    if (snapshot && isSnapshotInScope(snapshot, scope)) {
      found.push({ character: character, snapshot: snapshot });
    }
  }
  return found;
}

export function crafterInScope(): Character | null {
  const found = snapshotsInScope();
  const selected = selectedCharacter();
  for (const entry of found) {
    if (selected !== null && entry.character.slug === selected.slug) {
      return entry.character;
    }
  }
  if (found.length > 0) {
    return found[0].character;
  }
  return null;
}

export function inventoryCharactersInScope(): InventoryCharacter[] {
  const characters: InventoryCharacter[] = [];
  const known = state.inventory;
  if (known === null) {
    return characters;
  }
  const scope = currentPriceScope();
  for (const name of Object.keys(known.characters)) {
    const character = known.characters[name];
    if (isScope(scope, character.ruleset, character.faction)) {
      characters.push(character);
    }
  }
  return characters;
}

function isIncluded(character: InventoryCharacter): boolean {
  return crafting.list.excludedCharacters.indexOf(character.name) === -1;
}

export function includedInventoryCharacters(): InventoryCharacter[] {
  if (!crafting.list.useInventory) {
    return [];
  }
  return inventoryCharactersInScope().filter(isIncluded);
}

function isEnchanter(found: CharacterInScope): boolean {
  return professionOf(found.snapshot, ENCHANTING) !== null;
}

function hasEnchantingInBags(character: InventoryCharacter): boolean {
  return (character.professions || []).some(function isEnchanting(profession) {
    return profession.name === ENCHANTING;
  });
}

function supplyWith(stock: InventoryCharacter[], usesCooldowns: boolean): Supply {
  const hasEnchanter = snapshotsInScope().some(isEnchanter) || stock.some(hasEnchantingInBags);
  return { tsm: state.tsm, questie: state.questie, factionLetter: ownFactionLetter(), barteringRank: barteringRankOf(crafterInScope()), stock: stock, disenchant: state.disenchant, hasEnchanter: hasEnchanter, usesCooldowns: usesCooldowns };
}

export function currentSupply(): Supply {
  return supplyWith(includedInventoryCharacters(), false);
}

export function planSupply(plan: { usesCooldowns?: boolean }): Supply {
  return supplyWith(inventoryCharactersInScope(), Boolean(plan.usesCooldowns));
}

export function anyPlayerSupply(): Supply {
  return { tsm: state.tsm, questie: state.questie, factionLetter: ownFactionLetter(), barteringRank: 0, stock: [], disenchant: state.disenchant, hasEnchanter: false, usesCooldowns: false };
}
