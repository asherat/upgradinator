import { reactive } from "vue";
import { defaultCraftingList } from "../crafting-plan.ts";
import type { CraftingList } from "../crafting-plan.ts";
import { STORAGE_KEYS, readStorage, writeStorage } from "../state.ts";

export const crafting: { list: CraftingList } = reactive({ list: defaultCraftingList() }) as { list: CraftingList };

function storedCraftingList(): CraftingList {
  return Object.assign(defaultCraftingList(), readStorage(STORAGE_KEYS.crafting, {}));
}

export function loadCraftingList(): void {
  crafting.list = storedCraftingList();
  crafting.list.entries = [];
  crafting.list.overrides = {};
  crafting.list.scope = null;
}

export function reloadCraftingList(): void {
  const kept = { entries: crafting.list.entries, overrides: crafting.list.overrides, scope: crafting.list.scope };
  crafting.list = Object.assign(storedCraftingList(), kept);
}

export function saveCraftingList(): void {
  const saved: Partial<CraftingList> = Object.assign({}, crafting.list);
  delete saved.entries;
  delete saved.overrides;
  delete saved.scope;
  writeStorage(STORAGE_KEYS.crafting, saved);
}
