import { isMadeByOthers } from "./enchant-options.ts";
import type { EnchantOffer } from "./enchant-options.ts";
import { ownedVariants } from "./enchants.ts";
import type { OwnedVariant } from "./enchants.ts";
import { itemById } from "./item-catalog.ts";
import { plannedEnchant } from "./plan-enchants.ts";
import type { PlannedPick } from "./plan-enchants.ts";
import { isSamePick, slotPicks } from "./plan-pruning.ts";
import { activeSpec, characterWeights, itemScore, pairKeys, slotDefinitionByKey } from "./scoring.ts";
import type { Character, FolderData, Item, SlotDefinition, Snapshot } from "./types.ts";

const HANDS = ["MAIN_HAND", "OFF_HAND"];

type Division = (OwnedVariant | null)[];

type Effort = number[];

function copiesOfPick(planned: PlannedPick, snapshot: Snapshot, character: Character, folder: FolderData): OwnedVariant[] {
  const pick = planned.pick;
  const item = itemById(pick.itemId);
  if (item === null) {
    return [];
  }
  const weights = characterWeights(character, snapshot);
  function scoreOf(copy: OwnedVariant): number {
    return itemScore(copy.item, weights, planned.slotDefinition.key);
  }
  return ownedVariants(item, snapshot, character, folder).filter(function isPicked(copy) {
    return !pick.suffixName || isSamePick(pick, copy.item);
  }).sort(function bestFirst(first, second) {
    return scoreOf(second) - scoreOf(first);
  });
}

function slotsOfPair(slotKey: string): string[] {
  if (HANDS.indexOf(slotKey) !== -1) {
    return HANDS;
  }
  return pairKeys(slotKey).sort();
}

function pickInOtherSlot(slotKey: string, item: Item, snapshot: Snapshot, character: Character): PlannedPick[] {
  const plan = (character.plans || {})[activeSpec(character, snapshot)] || {};
  return slotPicks(plan, slotKey).filter(function isSameItem(pick) {
    return isSamePick(pick, item);
  }).map(function inSlot(pick): PlannedPick {
    return { slotDefinition: slotDefinitionByKey(slotKey) as SlotDefinition, pick: pick, item: item };
  });
}

function picksOfSameItem(planned: PlannedPick, snapshot: Snapshot, character: Character): PlannedPick[] {
  return slotsOfPair(planned.slotDefinition.key).flatMap(function pickIn(slotKey) {
    if (slotKey === planned.slotDefinition.key) {
      return [planned];
    }
    return pickInOtherSlot(slotKey, planned.item, snapshot, character);
  });
}

function divisionsOver(pickCount: number, copies: OwnedVariant[]): Division[] {
  if (pickCount === 0) {
    return [[]];
  }
  const choices: Division = copies.slice();
  if (copies.length < pickCount) {
    choices.push(null);
  }
  return choices.flatMap(function withChoice(choice) {
    const left = copies.filter(function isLeft(copy) {
      return copy !== choice;
    });
    return divisionsOver(pickCount - 1, left).map(function withRest(rest): Division {
      return [choice, ...rest];
    });
  });
}

function compareEfforts(first: Effort, second: Effort): number {
  for (const [position, amount] of first.entries()) {
    if (amount !== second[position]) {
      return amount - second[position];
    }
  }
  return 0;
}

function addEfforts(total: Effort, effort: Effort): Effort {
  return total.map(function addAmount(amount, position) {
    return amount + effort[position];
  });
}

export function copyOfPick(planned: PlannedPick, offers: EnchantOffer[], snapshot: Snapshot, character: Character, folder: FolderData): OwnedVariant | null {
  const picks = picksOfSameItem(planned, snapshot, character);
  function effortWith(copy: OwnedVariant | null, position: number): Effort {
    const pick = picks[position];
    const needed = plannedEnchant(pick, copy, offers, snapshot, folder);
    if (needed === null) {
      return [0, 0, 0, 0];
    }
    return [1, Number(needed.choice === null), needed.choice?.cost || 0, Number(isMadeByOthers(needed.choice))];
  }
  function compareDivisions(first: Division, second: Division): number {
    const firstEfforts = first.map(effortWith);
    const secondEfforts = second.map(effortWith);
    return compareEfforts(firstEfforts.reduce(addEfforts), secondEfforts.reduce(addEfforts)) || compareEfforts(firstEfforts[0], secondEfforts[0]);
  }
  const [easiest] = divisionsOver(picks.length, copiesOfPick(picks[0], snapshot, character, folder)).sort(compareDivisions);
  return easiest[picks.indexOf(planned)];
}

export function itemOfPick(planned: PlannedPick, copy: OwnedVariant | null): Item {
  if (copy === null || planned.pick.enchantId !== undefined || !isSamePick(planned.pick, copy.item)) {
    return planned.item;
  }
  return copy.item;
}
