import "./legacy.ts";
import { isBoundWhenGot } from "./craft-access.ts";
import { canGoOn, canPay, enchantOptions, savedGold } from "./enchant-options.ts";
import type { EnchantablePiece, EnchantOffer } from "./enchant-options.ts";
import { bestFirst, ownedVariants, withoutEnchant } from "./enchants.ts";
import type { OwnedVariant } from "./enchants.ts";
import { itemById } from "./item-catalog.ts";
import { itemUsableLevel } from "./item-levels.ts";
import { isSamePick, slotPicks } from "./plan-pruning.ts";
import { activeSpec, characterWeights } from "./scoring.ts";
import type { Character, EnchantChoice, FolderData, Item, PlanPick, SlotDefinition, Snapshot, Weights } from "./types.ts";

const HANDS = ["MAIN_HAND", "OFF_HAND"];

export interface PlannedPick {
  slotDefinition: SlotDefinition;
  pick: PlanPick;
  item: Item;
}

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

function picksOfSameItem(planned: PlannedPick, snapshot: Snapshot, character: Character): Map<string, PlanPick> {
  const slotKey = planned.slotDefinition.key;
  const picks = new Map([[slotKey, planned.pick]]);
  if (HANDS.indexOf(slotKey) === -1) {
    return picks;
  }
  const plan = (character.plans || {})[activeSpec(character, snapshot)] || {};
  return new Map(HANDS.flatMap(function pickInHand(hand): [string, PlanPick][] {
    const pick = picks.get(hand) || slotPicks(plan, hand).find(function isSameItem(other) {
      return isSamePick(other, planned.item);
    });
    if (pick === undefined) {
      return [];
    }
    return [[hand, pick]];
  }));
}

function copyForEach(picks: Map<string, PlanPick>, copies: OwnedVariant[], weights: Weights): Map<string, OwnedVariant> {
  const left = new Set(copies);
  const copyBySlot = new Map<string, OwnedVariant>();
  function take(slotKey: string, copy: OwnedVariant | undefined): void {
    if (copy !== undefined && !copyBySlot.has(slotKey)) {
      copyBySlot.set(slotKey, copy);
      left.delete(copy);
    }
  }
  for (const [slotKey, pick] of picks) {
    take(slotKey, [...left].find(function carriesItsEnchant(copy) {
      return copy.item.enchantId === pick.enchantId;
    }));
  }
  for (const slotKey of picks.keys()) {
    take(slotKey, bestFirst([...left], weights, slotKey)[0]);
  }
  return copyBySlot;
}

function pieceToEnchant(planned: PlannedPick, copy: OwnedVariant | undefined, snapshot: Snapshot, folder: FolderData): EnchantablePiece {
  const wornFromLevel = Math.max(snapshot.level, itemUsableLevel(planned.item, snapshot, folder));
  if (copy === undefined) {
    return { item: withoutEnchant(planned.item), slotDefinition: planned.slotDefinition, isBound: isBoundWhenGot(planned.item), wornFromLevel: wornFromLevel };
  }
  return { item: copy.item, slotDefinition: planned.slotDefinition, isBound: copy.isBound, wornFromLevel: wornFromLevel };
}

function compareCosts(first: EnchantOffer, second: EnchantOffer): number {
  return first.choice.cost - second.choice.cost;
}

function bestWay(piece: EnchantablePiece, ways: EnchantOffer[], weights: Weights, snapshot: Snapshot): EnchantChoice | null {
  const [preferred] = enchantOptions(piece, ways, weights, snapshot);
  if (preferred !== undefined) {
    return preferred.choice;
  }
  const [cheapest] = ways.slice().sort(compareCosts);
  return cheapest?.choice || null;
}

export function plannedEnchant(planned: PlannedPick, itemPrice: number, offers: EnchantOffer[], snapshot: Snapshot, character: Character, folder: FolderData): PlannedEnchant | null {
  const enchantId = planned.pick.enchantId;
  if (enchantId === undefined) {
    return null;
  }
  const weights = characterWeights(character, snapshot);
  const copies = copiesOfPick(planned.pick, snapshot, character, folder);
  const copy = copyForEach(picksOfSameItem(planned, snapshot, character), copies, weights).get(planned.slotDefinition.key);
  if (copy !== undefined && copy.item.enchantId === enchantId) {
    return null;
  }
  const piece = pieceToEnchant(planned, copy, snapshot, folder);
  const ways = offers.filter(function givesIt(offer) {
    return offer.choice.enchantId === enchantId && canGoOn(offer, piece);
  });
  const gold = savedGold(snapshot, character, folder);
  const payable = ways.filter(function fitsYourGold(offer) {
    return canPay(itemPrice + offer.choice.cost, gold, character);
  });
  return { enchantId: enchantId, choice: bestWay(piece, payable, weights, snapshot) || bestWay(piece, ways, weights, snapshot) };
}
