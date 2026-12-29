import { countedOffers, enchantOffers, isMadeByOthers, offersLeft } from "./enchant-options.ts";
import type { EnchantOffer } from "./enchant-options.ts";
import { ownedVariants } from "./enchants.ts";
import type { OwnedVariant } from "./enchants.ts";
import { itemById } from "./item-catalog.ts";
import { plannedEnchant } from "./plan-enchants.ts";
import type { PlannedEnchant } from "./plan-enchants.ts";
import { isSamePick } from "./plan-picks.ts";
import type { PlannedPick } from "./plan-picks.ts";
import { itemScore, pairKeys } from "./scoring.ts";
import type { Character, EnchantChoice, FolderData, Item, Snapshot, Weights } from "./types.ts";

const HANDS = ["MAIN_HAND", "OFF_HAND"];

type Division = (OwnedVariant | null)[];

type Effort = number[];

export interface PlanOwner {
  weights: Weights;
  snapshot: Snapshot;
  character: Character;
  folder: FolderData;
  usesOtherEnchanters: boolean;
}

export interface SettledPick {
  planned: PlannedPick;
  copy: OwnedVariant | null;
  item: Item;
  enchant: PlannedEnchant | null;
}

function isEnchanted(planned: PlannedPick): boolean {
  return planned.pick.enchantId !== undefined;
}

export function offersForPicks(picks: PlannedPick[], owner: PlanOwner): EnchantOffer[] {
  if (!picks.some(isEnchanted)) {
    return [];
  }
  return enchantOffers(owner.snapshot, owner.character, owner.folder);
}

function copiesOfPick(planned: PlannedPick, owner: PlanOwner): OwnedVariant[] {
  const pick = planned.pick;
  function scoreOf(copy: OwnedVariant): number {
    return itemScore(copy.item, owner.weights, planned.slotDefinition.key);
  }
  return ownedVariants(itemById(pick.itemId) as Item, owner.snapshot, owner.character, owner.folder).filter(function isPicked(copy) {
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

function picksOfSameItem(planned: PlannedPick, picks: PlannedPick[]): PlannedPick[] {
  return slotsOfPair(planned.slotDefinition.key).flatMap(function picksIn(slotKey) {
    return picks.filter(function isSameItem(other) {
      return other.slotDefinition.key === slotKey && isSamePick(other.pick, planned.item);
    });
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

function easiestEnchant(planned: PlannedPick, copy: OwnedVariant | null, offers: EnchantOffer[], owner: PlanOwner): PlannedEnchant | null {
  const enchant = plannedEnchant(planned, copy, countedOffers(offers, owner.usesOtherEnchanters), owner.snapshot, owner.folder);
  if (enchant === null || enchant.choice !== null) {
    return enchant;
  }
  return plannedEnchant(planned, copy, offers, owner.snapshot, owner.folder);
}

function itemWithCopy(planned: PlannedPick, copy: OwnedVariant | null): Item {
  if (copy === null || isEnchanted(planned) || !isSamePick(planned.pick, copy.item)) {
    return planned.item;
  }
  return copy.item;
}

function choicesOf(settled: SettledPick[]): EnchantChoice[] {
  return settled.flatMap(function choiceOf(pick) {
    return pick.enchant?.choice || [];
  });
}

function settledWith(division: Division, picks: PlannedPick[], offers: EnchantOffer[], taken: EnchantChoice[], owner: PlanOwner): SettledPick[] {
  const settled: SettledPick[] = [];
  for (const [position, copy] of division.entries()) {
    const planned = picks[position];
    const enchant = easiestEnchant(planned, copy, offersLeft(offers, taken.concat(choicesOf(settled))), owner);
    settled.push({ planned: planned, copy: copy, item: itemWithCopy(planned, copy), enchant: enchant });
  }
  return settled;
}

function effortOf(settled: SettledPick, owner: PlanOwner): Effort {
  if (settled.enchant === null) {
    return [0, 0, 0, 0, 0];
  }
  const choice = settled.enchant.choice;
  const byOthers = isMadeByOthers(choice);
  return [1, Number(choice === null), Number(byOthers && !owner.usesOtherEnchanters), choice?.cost || 0, Number(byOthers)];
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

function easiestDivision(picks: PlannedPick[], offers: EnchantOffer[], taken: EnchantChoice[], owner: PlanOwner): SettledPick[] {
  function effortsOf(settled: SettledPick[]): Effort[] {
    return settled.map(function effort(pick) {
      return effortOf(pick, owner);
    });
  }
  const [easiest] = divisionsOver(picks.length, copiesOfPick(picks[0], owner)).map(function settle(division) {
    return settledWith(division, picks, offers, taken, owner);
  }).sort(function compareDivisions(first, second) {
    const firstEfforts = effortsOf(first);
    const secondEfforts = effortsOf(second);
    return compareEfforts(firstEfforts.reduce(addEfforts), secondEfforts.reduce(addEfforts)) || compareEfforts(firstEfforts[0], secondEfforts[0]);
  });
  return easiest;
}

export function settledPicks(picks: PlannedPick[], offers: EnchantOffer[], owner: PlanOwner): SettledPick[] {
  const settled = new Map<PlannedPick, SettledPick>();
  for (const planned of picks) {
    if (settled.has(planned)) {
      continue;
    }
    for (const pick of easiestDivision(picksOfSameItem(planned, picks), offers, choicesOf([...settled.values()]), owner)) {
      settled.set(pick.planned, pick);
    }
  }
  return picks.map(function settledOf(planned) {
    return settled.get(planned) as SettledPick;
  });
}

export function settledPick(planned: PlannedPick, picks: PlannedPick[], offers: EnchantOffer[], owner: PlanOwner): SettledPick {
  return settledPicks(picksOfSameItem(planned, picks), offers, owner).find(function isThisPick(settled) {
    return settled.planned === planned;
  }) as SettledPick;
}

export function itemOfPick(planned: PlannedPick, picks: PlannedPick[], owner: PlanOwner): Item {
  if (isEnchanted(planned)) {
    return planned.item;
  }
  return settledPick(planned, picks, offersForPicks(picksOfSameItem(planned, picks), owner), owner).item;
}
