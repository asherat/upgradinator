import { reactive } from "vue";
import { defaultCraftingList } from "../crafting-plan.ts";
import type { CraftingList } from "../crafting-plan.ts";
import { STORAGE_KEYS, readStorage, writeStorage } from "../state.ts";

export const crafting: { list: CraftingList } = reactive({ list: defaultCraftingList() }) as { list: CraftingList };

export function loadCraftingList(): void {
  crafting.list = Object.assign(defaultCraftingList(), readStorage(STORAGE_KEYS.crafting, {}));
  crafting.list.entries = [];
  crafting.list.overrides = {};
}

export function reloadCraftingList(): void {
  const kept = { entries: crafting.list.entries, overrides: crafting.list.overrides, scope: crafting.list.scope };
  crafting.list = Object.assign(defaultCraftingList(), readStorage(STORAGE_KEYS.crafting, {}), kept);
}

export function saveCraftingList(): void {
  const saved: Partial<CraftingList> = Object.assign({}, crafting.list);
  delete saved.entries;
  delete saved.overrides;
  writeStorage(STORAGE_KEYS.crafting, saved);
}
