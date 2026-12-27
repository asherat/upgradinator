import { isBoundWhenGot } from "./craft-access.ts";
import { bestWays } from "./enchant-options.ts";
import type { EnchantablePiece, EnchantOffer } from "./enchant-options.ts";
import { withoutEnchant } from "./enchants.ts";
import type { OwnedVariant } from "./enchants.ts";
import { itemUsableLevel } from "./item-levels.ts";
import type { EnchantChoice, FolderData, Item, PlanPick, SlotDefinition, Snapshot } from "./types.ts";

export interface PlannedPick {
  slotDefinition: SlotDefinition;
  pick: PlanPick;
  item: Item;
}

export interface PlannedEnchant {
  enchantId: number;
  choice: EnchantChoice | null;
}

function pieceToEnchant(planned: PlannedPick, copy: OwnedVariant | null, snapshot: Snapshot, folder: FolderData): EnchantablePiece {
  const wornFromLevel = Math.max(snapshot.level, itemUsableLevel(planned.item, snapshot, folder));
  if (copy === null) {
    return { item: withoutEnchant(planned.item), slotDefinition: planned.slotDefinition, isBound: isBoundWhenGot(planned.item), wornFromLevel: wornFromLevel };
  }
  return { item: copy.item, slotDefinition: planned.slotDefinition, isBound: copy.isBound, wornFromLevel: wornFromLevel };
}

export function plannedEnchant(planned: PlannedPick, copy: OwnedVariant | null, offers: EnchantOffer[], snapshot: Snapshot, folder: FolderData): PlannedEnchant | null {
  const enchantId = planned.pick.enchantId;
  if (enchantId === undefined || copy?.item.enchantId === enchantId) {
    return null;
  }
  const [way] = bestWays(pieceToEnchant(planned, copy, snapshot, folder), offers.filter(function givesIt(offer) {
    return offer.choice.enchantId === enchantId;
  }));
  return { enchantId: enchantId, choice: way?.choice || null };
}
