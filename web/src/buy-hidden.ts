import { LEVELS_TO_WAIT, outfitsFor } from "./buy-outfits.ts";
import type { Outfit, Purse } from "./buy-outfits.ts";
import { stockOf } from "./buy-pieces.ts";
import type { Stock } from "./buy-pieces.ts";
import { enchantOffers, enchantOptions, offersForSlot } from "./enchant-options.ts";
import { ownedItems } from "./enchants.ts";
import { levelWorn } from "./item-levels.ts";
import { POINTS_PER_PURCHASE } from "./price-worth.ts";
import { bestOwnedVariant, characterSpecs, gainsInEverySlot, isAtLeast, isTwoHanded, isWorthwhileGain, itemScore, NO_WEAPON_PARTNERS, slotDefinitionByKey, slotsForItem, suitsSpec, weightsForSpec } from "./scoring.ts";
import type { SlotGain, WeaponPartners } from "./scoring.ts";
import type { Character, FolderData, Item, SlotDefinition, Snapshot, Weights } from "./types.ts";
import { isPairPart, slotSearch } from "./upgrades.ts";

interface SpecCheck {
  snapshot: Snapshot;
  character: Character;
  folder: FolderData;
  purse: Purse;
  stock: Stock;
  specKey: string;
  weights: Weights;
  partners: WeaponPartners | null;
}

function specChecks(character: Character, snapshot: Snapshot, folder: FolderData): SpecCheck[] {
  const purse: Purse = { offers: enchantOffers(snapshot, character, folder), gold: null };
  return characterSpecs(character, snapshot).map(function checkFor(specKey): SpecCheck {
    return { snapshot: snapshot, character: character, folder: folder, purse: purse, stock: stockOf(snapshot, folder), specKey: specKey, weights: weightsForSpec(character, snapshot, specKey), partners: null };
  });
}

function versionsForSlot(item: Item, slotDefinition: SlotDefinition, owned: Item[], check: SpecCheck): Item[] {
  const variant = bestOwnedVariant(item, owned, check.weights, slotDefinition.key);
  const wornFromLevel = levelWorn(item, check.snapshot, check.folder);
  const offers = offersForSlot(slotDefinition, check.purse.offers, check.weights);
  const options = enchantOptions({ item: variant, slotDefinition: slotDefinition, isBound: false, wornFromLevel: wornFromLevel }, offers, check.weights, check.snapshot);
  return [variant].concat(options.map(function itemOf(option) {
    return option.item;
  }));
}

function bestValue(outfits: Outfit[]): number | null {
  if (outfits.length === 0) {
    return null;
  }
  return Math.max(...outfits.map(function valueOf(outfit) {
    return outfit.value;
  }));
}

function outfitsSoonIn(check: SpecCheck, slotKey: string): Outfit[] {
  const search = slotSearch(slotDefinitionByKey(slotKey) as SlotDefinition, check.snapshot, check.character, check.specKey, LEVELS_TO_WAIT, check.folder);
  return outfitsFor(search, check.purse, check.stock).filter(function isSoonWorn(outfit) {
    return outfit.wornFrom <= search.maximumLevel;
  });
}

function partnersForSpec(check: SpecCheck): WeaponPartners {
  const oneHander = bestValue(outfitsSoonIn(check, "MAIN_HAND").filter(function isOneHanded(outfit) {
    return !isTwoHanded(outfit.item);
  }));
  const mainHand = bestValue(outfitsSoonIn(check, "OFF_HAND")) || 0;
  if (oneHander === null) {
    return { mainHand: mainHand, offHand: null };
  }
  return { mainHand: mainHand, offHand: oneHander - itemScore(check.snapshot.equipment.MAIN_HAND, check.weights, "MAIN_HAND") };
}

function partnersOf(item: Item, check: SpecCheck): WeaponPartners {
  if (!isPairPart(item, check.snapshot)) {
    return NO_WEAPON_PARTNERS;
  }
  if (check.partners === null) {
    check.partners = partnersForSpec(check);
  }
  return check.partners;
}

function isBuyForSpec(item: Item, check: SpecCheck): boolean {
  if (!suitsSpec(item, check.specKey, check.snapshot, check.folder)) {
    return false;
  }
  const owned = ownedItems(item, check.snapshot, check.character, check.folder);
  const versions = slotsForItem(item, check.snapshot).flatMap(function versionsIn(slotDefinition) {
    return versionsForSlot(item, slotDefinition, owned, check);
  });
  return gainsInEverySlot(item, check.snapshot, check.weights, versions, partnersOf(item, check)).some(function isWorthSlot(slot: SlotGain) {
    return isWorthwhileGain(slot.gain, slot.baseline) && isAtLeast(slot.gain, POINTS_PER_PURCHASE);
  });
}

export function buysForAnySpec(items: Item[], character: Character, snapshot: Snapshot, folder: FolderData): Set<number> {
  const checks = specChecks(character, snapshot, folder);
  const found = new Set<number>();
  for (const item of items) {
    const isBuy = checks.some(function countsForSpec(check) {
      return isBuyForSpec(item, check);
    });
    if (isBuy) {
      found.add(item.id);
    }
  }
  return found;
}
