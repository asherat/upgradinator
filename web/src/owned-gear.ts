import { INVENTORY_PLACES } from "./crafting-plan.ts";
import type { Character, FolderData, Item, ItemSource, RandomSuffix, Snapshot } from "./types.ts";

const OWNED_PLACE_NAMES: Record<string, string> = { bags: "bags", bank: "bank", mail: "mailbox" };
const ALT_GEAR_PLACES: ("bags" | "bank")[] = ["bags", "bank"];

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

function ownHolders(snapshot: Snapshot, character: Character, folder: FolderData) {
  const ownName = character.displayName || "";
  return inventoryInScope(snapshot, folder).filter(function isOwn(holder) {
    return holder.name === ownName;
  });
}

interface AltCopies {
  holder: string;
  place: "bags" | "bank";
  copies: number[][];
}

function altUnboundCopies(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): AltCopies[] {
  const ownName = character.displayName || "";
  const found: AltCopies[] = [];
  for (const holder of inventoryInScope(snapshot, folder)) {
    const unbound = holder.unboundGear;
    if (holder.name === ownName || unbound === undefined) {
      continue;
    }
    for (const place of ALT_GEAR_PLACES) {
      const copies = unbound[place][item.id];
      if (copies) {
        found.push({ holder: holder.name, place: place, copies: copies });
      }
    }
  }
  return found;
}

function addSuffixes(suffixes: RandomSuffix[], item: Item, copies: number[][]): void {
  for (const bonusIds of copies) {
    for (const suffix of suffixesOfBonusIds(item, bonusIds)) {
      if (suffixes.indexOf(suffix) === -1) {
        suffixes.push(suffix);
      }
    }
  }
}

export function ownedSuffixes(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): RandomSuffix[] {
  const suffixes: RandomSuffix[] = [];
  if (!item.randomSuffixes) {
    return suffixes;
  }
  for (const holder of ownHolders(snapshot, character, folder)) {
    addSuffixes(suffixes, item, (holder.gearBonusIds || {})[item.id] || []);
  }
  if (suffixes.length === 0) {
    for (const found of altUnboundCopies(item, snapshot, character, folder)) {
      addSuffixes(suffixes, item, found.copies);
    }
  }
  return suffixes;
}

function altGearSources(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): ItemSource[] {
  return altUnboundCopies(item, snapshot, character, folder).map(function sourceOf(found): ItemSource {
    return { type: "owned", place: OWNED_PLACE_NAMES[found.place], holder: found.holder };
  });
}

export function ownedSources(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): ItemSource[] {
  const sources: ItemSource[] = [];
  for (const holder of ownHolders(snapshot, character, folder)) {
    for (const place of INVENTORY_PLACES) {
      if (holder[place][item.id]) {
        sources.push({ type: "owned", place: OWNED_PLACE_NAMES[place] });
      }
    }
  }
  if (sources.length > 0) {
    return sources;
  }
  return altGearSources(item, snapshot, character, folder);
}

export function ownedCopies(item: Item, snapshot: Snapshot, character: Character, folder: FolderData): number {
  let copies = 0;
  for (const holder of ownHolders(snapshot, character, folder)) {
    for (const place of INVENTORY_PLACES) {
      copies += holder[place][item.id] || 0;
    }
  }
  if (copies > 0) {
    return copies;
  }
  for (const found of altUnboundCopies(item, snapshot, character, folder)) {
    copies += found.copies.length;
  }
  return copies;
}
