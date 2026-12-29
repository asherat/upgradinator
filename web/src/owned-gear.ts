import { INVENTORY_PLACES, PLACE_NAMES } from "./crafting-plan.ts";
import type { GearByPlace, GearCopy, InventoryCharacter, InventoryPlace } from "./crafting-plan.ts";
import type { Character, FolderData, Item, ItemSource, RandomSuffix, Snapshot } from "./types.ts";

type AltPlace = "bags" | "bank";

const ALT_PLACES: AltPlace[] = ["bags", "bank"];

export interface HeldStack {
  source: ItemSource;
  count: number;
}

export function inventoryInScope(snapshot: Snapshot, folder: FolderData) {
  if (folder.inventory === null) {
    return [];
  }
  const characters = folder.inventory.characters;
  return Object.keys(characters).map(function characterOf(name) {
    return characters[name];
  }).filter(function isSameRealmAndFaction(character) {
    return character.ruleset === snapshot.ruleset && character.faction === snapshot.faction;
  });
}

export function suffixesOfBonusIds(item: Item, bonusIds: number[]): RandomSuffix[] {
  return (item.randomSuffixes || []).filter(function isInLink(suffix) {
    return bonusIds.indexOf(suffix.bonusId) !== -1;
  });
}

export function ownHolders(snapshot: Snapshot, character: Character, folder: FolderData) {
  const ownName = character.displayName || "";
  return inventoryInScope(snapshot, folder).filter(function isOwn(holder) {
    return holder.name === ownName;
  });
}

export function altHolders(snapshot: Snapshot, character: Character, folder: FolderData): InventoryCharacter[] {
  const ownName = character.displayName || "";
  return inventoryInScope(snapshot, folder).filter(function isAlt(holder) {
    return holder.name !== ownName;
  });
}

interface AltCopies {
  holder: string;
  place: AltPlace;
  copies: GearCopy[];
}

function copiesIn(gear: GearByPlace | undefined, place: InventoryPlace, itemId: number): GearCopy[] {
  const placed = (gear || {})[place] || {};
  return placed[itemId] || [];
}

function sourceIn(place: InventoryPlace): ItemSource {
  return { type: "owned", place: PLACE_NAMES[place] };
}

function altSource(found: Pick<AltCopies, "holder" | "place">): ItemSource {
  return Object.assign(sourceIn(found.place), { holder: found.holder });
}

function everyCopy<Copy extends GearCopy>(copies: Copy[], count: number): Copy[] {
  const missing = count - copies.length;
  if (copies.length === 0 || missing <= 0) {
    return copies;
  }
  const repeated = copies.find(function isPlain(copy) {
    return copy.enchantId === 0;
  }) || copies[0];
  return copies.concat(new Array<Copy>(missing).fill(repeated));
}

function countIn(holder: InventoryCharacter, place: InventoryPlace, itemId: number): number {
  return holder[place][itemId] || 0;
}

function unboundCopies(holder: InventoryCharacter, place: InventoryPlace, itemId: number): GearCopy[] {
  const unbound = copiesIn(holder.unboundGear, place, itemId);
  if (copiesIn(holder.gearCopies, place, itemId).length > unbound.length) {
    return unbound;
  }
  return everyCopy(unbound, countIn(holder, place, itemId));
}

function altUnboundCopies(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): AltCopies[] {
  const found: AltCopies[] = [];
  for (const holder of altHolders(snapshot, character, folder)) {
    for (const place of ALT_PLACES) {
      const copies = unboundCopies(holder, place, item.id);
      if (copies.length > 0) {
        found.push({ holder: holder.name, place: place, copies: copies });
      }
    }
  }
  return found;
}

export interface OwnedCopy extends GearCopy {
  isBound: boolean;
  source: ItemSource;
}

function isSameCopy(first: GearCopy, second: GearCopy): boolean {
  return first.enchantId === second.enchantId && first.bonusIds.join() === second.bonusIds.join();
}

function savesUnboundGear(holder: InventoryCharacter, place: InventoryPlace): boolean {
  return (holder.unboundGear || {})[place] !== undefined;
}

function heldCopies(item: Item, holder: InventoryCharacter, place: InventoryPlace): OwnedCopy[] {
  const unbound = copiesIn(holder.unboundGear, place, item.id).slice();
  const saysWhatIsUnbound = savesUnboundGear(holder, place);
  return copiesIn(holder.gearCopies, place, item.id).map(function withBinding(copy): OwnedCopy {
    const position = unbound.findIndex(function isThisCopy(other) {
      return isSameCopy(other, copy);
    });
    if (position !== -1) {
      unbound.splice(position, 1);
    }
    return { bonusIds: copy.bonusIds, enchantId: copy.enchantId, isBound: saysWhatIsUnbound && position === -1, source: sourceIn(place) };
  });
}

function altCopies(found: AltCopies): OwnedCopy[] {
  return found.copies.map(function unboundCopy(copy): OwnedCopy {
    return { bonusIds: copy.bonusIds, enchantId: copy.enchantId, isBound: false, source: altSource(found) };
  });
}

function sourceOfCopy(copy: OwnedCopy): ItemSource {
  return copy.source;
}

export function ownedGearCopies(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): OwnedCopy[] {
  const copies: OwnedCopy[] = [];
  for (const holder of ownHolders(snapshot, character, folder)) {
    for (const place of INVENTORY_PLACES) {
      copies.push(...everyCopy(heldCopies(item, holder, place), countIn(holder, place, item.id)));
    }
  }
  if (copies.length === 0) {
    copies.push(...altUnboundCopies(item, snapshot, character, folder).flatMap(altCopies));
  }
  return copies;
}

function ownStacks(itemId: number, snapshot: Snapshot, character: Character, folder: FolderData): HeldStack[] {
  const stacks: HeldStack[] = [];
  for (const holder of ownHolders(snapshot, character, folder)) {
    for (const place of INVENTORY_PLACES) {
      const count = countIn(holder, place, itemId);
      if (count > 0) {
        stacks.push({ source: sourceIn(place), count: count });
      }
    }
  }
  return stacks;
}

export function heldStacks(itemId: number, snapshot: Snapshot, character: Character, folder: FolderData): HeldStack[] {
  const stacks = ownStacks(itemId, snapshot, character, folder);
  for (const holder of altHolders(snapshot, character, folder)) {
    for (const place of ALT_PLACES) {
      const count = countIn(holder, place, itemId);
      if (count > 0) {
        stacks.push({ source: altSource({ holder: holder.name, place: place }), count: count });
      }
    }
  }
  return stacks;
}

function sourceOfStack(stack: HeldStack): ItemSource {
  return stack.source;
}

function sourcePerCopy(stack: HeldStack): ItemSource[] {
  return new Array<ItemSource>(stack.count).fill(stack.source);
}

export function ownedSources(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): ItemSource[] {
  const sources = ownStacks(item.id, snapshot, character, folder).map(sourceOfStack);
  if (sources.length > 0) {
    return sources;
  }
  return altUnboundCopies(item, snapshot, character, folder).map(altSource);
}

export function sourceOfEachCopy(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): ItemSource[] {
  const sources = ownStacks(item.id, snapshot, character, folder).flatMap(sourcePerCopy);
  if (sources.length > 0) {
    return sources;
  }
  return altUnboundCopies(item, snapshot, character, folder).flatMap(altCopies).map(sourceOfCopy);
}

export function ownedCopies(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): number {
  return sourceOfEachCopy(item, snapshot, character, folder).length;
}
