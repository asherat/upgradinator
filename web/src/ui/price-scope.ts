import { isIgnoredCharacter } from "../crafting-plan.ts";
import type { InventoryCharacter, Supply } from "../crafting-plan.ts";
import { factionLetterOf } from "../prices.ts";
import { professionOf, savedBarteringRank, selectedCharacter, state } from "../state.ts";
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
    const snapshot = state.snapshots[character.slug];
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
  const character = selectedCharacter();
  if (character !== null && state.snapshots[character.slug]) {
    const snapshot = state.snapshots[character.slug];
    return { ruleset: snapshot.ruleset, faction: snapshot.faction as string };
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
    const snapshot = state.snapshots[character.slug];
    if (snapshot && isSnapshotInScope(snapshot, scope)) {
      found.push({ character: character, snapshot: snapshot });
    }
  }
  return found;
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

function hasEnchanterAmong(characters: CharacterInScope[], stock: InventoryCharacter[]): boolean {
  return characters.some(isEnchanter) || stock.some(hasEnchantingInBags);
}

function supplyWith(stock: InventoryCharacter[], hasEnchanter: boolean): Supply {
  return { tsm: state.tsm, questie: state.questie, factionLetter: ownFactionLetter(), barteringRank: savedBarteringRank(), stock: stock, disenchant: state.disenchant, hasEnchanter: hasEnchanter };
}

export function currentSupply(): Supply {
  const stock = includedInventoryCharacters();
  return supplyWith(stock, hasEnchanterAmong(snapshotsInScope(), stock));
}

export function planSupply(crafterName: string, ignoredCharacters: string[]): Supply {
  function isInPlan(found: CharacterInScope): boolean {
    return !isIgnoredCharacter(found.character.displayName, crafterName, ignoredCharacters);
  }
  function isStockInPlan(character: InventoryCharacter): boolean {
    return !isIgnoredCharacter(character.name, crafterName, ignoredCharacters);
  }
  const stock = inventoryCharactersInScope();
  return supplyWith(stock, hasEnchanterAmong(snapshotsInScope().filter(isInPlan), stock.filter(isStockInPlan)));
}
