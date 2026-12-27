import { buysOfPlayer, isOneHandedBuy } from "./buy-and-enchant.ts";
import type { Buy } from "./buy-and-enchant.ts";
import { enchantOffers, enchantOptions, offersForSlot } from "./enchant-options.ts";
import type { EnchantOffer } from "./enchant-options.ts";
import { ownedItems } from "./enchants.ts";
import { itemUsableLevel } from "./item-levels.ts";
import { POINTS_PER_PURCHASE } from "./price-worth.ts";
import { bestOwnedVariant, characterSpecs, gainsInEverySlot, isAtLeast, isWorthwhileGain, NO_WEAPON_PARTNERS, slotDefinitionByKey, slotsForItem, suitsSpec, weightsForSpec } from "./scoring.ts";
import type { SlotGain, WeaponPartners } from "./scoring.ts";
import type { Character, FolderData, Item, SlotDefinition, Snapshot, Weights } from "./types.ts";
import { isPairPart, slotSearch } from "./upgrades.ts";

interface SpecCheck {
  snapshot: Snapshot;
  character: Character;
  folder: FolderData;
  lookaheadLevels: number;
  offers: EnchantOffer[];
  specKey: string;
  weights: Weights;
  partners: WeaponPartners | null;
}

function specChecks(character: Character, snapshot: Snapshot, lookaheadLevels: number, folder: FolderData): SpecCheck[] {
  const offers = enchantOffers(snapshot, character, folder);
  return characterSpecs(character, snapshot).map(function checkFor(specKey): SpecCheck {
    return { snapshot: snapshot, character: character, folder: folder, lookaheadLevels: lookaheadLevels, offers: offers, specKey: specKey, weights: weightsForSpec(character, snapshot, specKey), partners: null };
  });
}

function versionsForSlot(item: Item, slotDefinition: SlotDefinition, owned: Item[], check: SpecCheck): Item[] {
  const variant = bestOwnedVariant(item, owned, check.weights, slotDefinition.key);
  const wornFromLevel = Math.max(check.snapshot.level, itemUsableLevel(item, check.snapshot, check.folder));
  const offers = offersForSlot(slotDefinition, check.offers, check.weights);
  const options = enchantOptions({ item: variant, slotDefinition: slotDefinition, isBound: false, wornFromLevel: wornFromLevel }, offers, check.weights, check.snapshot);
  return [variant].concat(options.map(function itemOf(option) {
    return option.item;
  }));
}

function bestGain(buys: Buy[]): number | null {
  if (buys.length === 0) {
    return null;
  }
  return Math.max(...buys.map(function gainOf(buy) {
    return buy.gain;
  }));
}

function partnersForSpec(check: SpecCheck): WeaponPartners {
  const buysIn = buysOfPlayer(check.snapshot, check.character, check.folder);
  function buysInHand(slotKey: string): Buy[] {
    return buysIn(slotSearch(slotDefinitionByKey(slotKey) as SlotDefinition, check.snapshot, check.character, check.specKey, check.lookaheadLevels, check.folder));
  }
  return { mainHand: bestGain(buysInHand("OFF_HAND")) || 0, offHand: bestGain(buysInHand("MAIN_HAND").filter(isOneHandedBuy)) };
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

export function buysForAnySpec(items: Item[], character: Character, snapshot: Snapshot, lookaheadLevels: number, folder: FolderData): Set<number> {
  const checks = specChecks(character, snapshot, lookaheadLevels, folder);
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
