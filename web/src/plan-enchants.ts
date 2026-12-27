import "./legacy.ts";
import { isBoundWhenGot } from "./craft-access.ts";
import { canGoOn } from "./enchant-options.ts";
import type { EnchantablePiece, EnchantOffer } from "./enchant-options.ts";
import { ownedVariants } from "./enchants.ts";
import type { OwnedVariant } from "./enchants.ts";
import { itemById } from "./item-catalog.ts";
import { itemUsableLevel } from "./item-levels.ts";
import { isSamePick } from "./plan-pruning.ts";
import type { Character, EnchantChoice, FolderData, Item, PlanPick, SlotDefinition, Snapshot } from "./types.ts";

export interface PlannedEnchant {
  enchantId: number;
  choice: EnchantChoice | null;
}

function copiesOfPick(pick: PlanPick, snapshot: Snapshot, character: Character, folder: FolderData): OwnedVariant[] {
  const item = itemById(pick.itemId);
  if (item === null) {
    return [];
  }
  return ownedVariants(item, snapshot, character, folder).filter(function isPicked(copy) {
    return isSamePick(pick, copy.item);
  });
}

function isBoundPick(item: Item, copies: OwnedVariant[]): boolean {
  if (copies.length === 0) {
    return isBoundWhenGot(item);
  }
  return copies.every(function isBound(copy) {
    return copy.isBound;
  });
}

function compareOwnFirst(first: EnchantOffer, second: EnchantOffer): number {
  return Number(first.choice.maker.kind === "other") - Number(second.choice.maker.kind === "other") || first.choice.cost - second.choice.cost;
}

function choiceFor(enchantId: number, piece: EnchantablePiece, offers: EnchantOffer[]): EnchantChoice | null {
  const ways = offers.filter(function givesIt(offer) {
    return offer.choice.enchantId === enchantId && canGoOn(offer, piece);
  }).sort(compareOwnFirst);
  if (ways.length === 0) {
    return null;
  }
  return ways[0].choice;
}

export function plannedEnchant(pick: PlanPick, item: Item, slotDefinition: SlotDefinition, offers: EnchantOffer[], snapshot: Snapshot, character: Character, folder: FolderData): PlannedEnchant | null {
  const enchantId = pick.enchantId;
  if (enchantId === undefined) {
    return null;
  }
  const copies = copiesOfPick(pick, snapshot, character, folder);
  const isDone = copies.some(function carriesIt(copy) {
    return copy.item.enchantId === enchantId;
  });
  if (isDone) {
    return null;
  }
  const wornFromLevel = Math.max(snapshot.level, itemUsableLevel(item, snapshot, folder));
  const piece: EnchantablePiece = { item: item, slotDefinition: slotDefinition, isBound: isBoundPick(item, copies), wornFromLevel: wornFromLevel };
  return { enchantId: enchantId, choice: choiceFor(enchantId, piece, offers) };
}
