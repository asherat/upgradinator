import "./legacy.ts";
import { isBoundWhenGot } from "./craft-access.ts";
import type { GearCopy } from "./crafting-plan.ts";
import { ownedGearCopies, suffixesOfBonusIds } from "./owned-gear.ts";
import { effectValue, itemScore, itemWithSuffix, mergedStats } from "./scoring.ts";
import type { Character, CountedEffect, EnchantEffect, EnchantFit, FolderData, Item, ItemSource, Snapshot, Swing, Weights } from "./types.ts";

const NO_MAIN_HAND: Swing = { seconds: 0, averageHit: 0 };
const UNKNOWN_ENCHANT = "an unknown enchant";

export interface OwnedVariant {
  item: Item;
  isBound: boolean;
  source: ItemSource;
}

function enchantEffect(enchantId: number): EnchantEffect | null {
  return window.FOREVER_ENCHANTS?.effects[enchantId] || null;
}

export function enchantText(enchantId: number): string {
  const effect = enchantEffect(enchantId);
  if (effect === null) {
    return UNKNOWN_ENCHANT;
  }
  return effect.text;
}

export function isKitEnchant(enchantId: number): boolean {
  return Object.values(window.FOREVER_ENCHANTS?.items || {}).some(function givesIt(kit) {
    return kit.enchant === enchantId;
  });
}

export function fitsEnchant(fits: EnchantFit[], item: Item): boolean {
  return fits.some(function takesItem(fit) {
    return fit.slots.indexOf(item.slot) !== -1 && (fit.subclasses === undefined || fit.subclasses.indexOf(item.itemSubclass) !== -1);
  });
}

export function canBeEnchanted(item: Item): boolean {
  return (window.FOREVER_ENCHANTS?.fits || []).some(function hasEnchant(fits) {
    return fitsEnchant(fits, item);
  });
}

export function withoutEnchant(item: Item): Item {
  return item.unenchanted || item;
}

function numbersOf(item: Item): string {
  return JSON.stringify([item.stats, item.armor || 0, item.weapon?.damagePerSecond || 0]);
}

export function enchantIsCounted(item: Item): boolean {
  return numbersOf(item) !== numbersOf(withoutEnchant(item));
}

function addWeaponDamage(item: Item, amount: number): void {
  const weapon = item.weapon;
  if (weapon === undefined || !weapon.speed) {
    return;
  }
  item.weapon = {
    minimumDamage: (weapon.minimumDamage || 0) + amount,
    maximumDamage: (weapon.maximumDamage || 0) + amount,
    speed: weapon.speed,
    damagePerSecond: weapon.damagePerSecond + amount / weapon.speed
  };
}

function addProc(item: Item, proc: CountedEffect): void {
  const value = effectValue(proc, item, NO_MAIN_HAND);
  item.stats = mergedStats(item.stats, value.stats);
  if (item.weapon) {
    item.weapon = Object.assign({}, item.weapon, { damagePerSecond: item.weapon.damagePerSecond + value.damagePerSecond });
  }
}

function addEnchant(item: Item, effect: EnchantEffect): void {
  item.stats = mergedStats(item.stats, effect.stats || {});
  if (effect.armor) {
    item.armor = (item.armor || 0) + effect.armor;
  }
  if (effect.weaponDamage) {
    addWeaponDamage(item, effect.weaponDamage);
  }
  if (effect.proc) {
    addProc(item, effect.proc);
  }
}

export function withEnchant(item: Item, enchantId: number): Item {
  const bare = withoutEnchant(item);
  if (enchantId === 0) {
    return bare;
  }
  const enchanted: Item = Object.assign({}, bare, { enchantId: enchantId, unenchanted: bare });
  const effect = enchantEffect(enchantId);
  if (effect !== null) {
    addEnchant(enchanted, effect);
  }
  return enchanted;
}

export function itemOfCopy(item: Item, copy: GearCopy): Item {
  const suffix = suffixesOfBonusIds(item, copy.bonusIds)[0];
  if (suffix === undefined) {
    return withEnchant(item, copy.enchantId);
  }
  return withEnchant(itemWithSuffix(item, suffix), copy.enchantId);
}

export function ownedVariants(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): OwnedVariant[] {
  const variants: OwnedVariant[] = [];
  for (const copy of ownedGearCopies(item, snapshot, character, folder)) {
    const variant = itemOfCopy(item, copy);
    if (!item.randomSuffixes || variant.suffix) {
      variants.push({ item: variant, isBound: copy.isBound || isBoundWhenGot(item), source: copy.source });
    }
  }
  return variants;
}

export function bestFirst(copies: OwnedVariant[], weights: Weights, slotKey: string): OwnedVariant[] {
  function compareCopies(first: OwnedVariant, second: OwnedVariant): number {
    return itemScore(second.item, weights, slotKey) - itemScore(first.item, weights, slotKey) || Number(first.isBound) - Number(second.isBound);
  }
  return copies.slice().sort(compareCopies);
}

export function ownedItems(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): Item[] {
  return ownedVariants(item, snapshot, character, folder).map(function itemOf(variant) {
    return variant.item;
  });
}
