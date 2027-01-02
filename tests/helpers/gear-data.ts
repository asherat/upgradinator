import { runPublicScript } from "./globals.ts";
import { itemsInGame } from "../../web/src/item-catalog.ts";

const DATA_SCRIPTS = ["items", "item-scan", "later-items", "item-effects", "item-limits", "enchants", "recipes", "crafting-items", "recipe-levels", "quests", "training-costs", "favor-items", "vendor-stock", "vendor-reputations", "zones", "npc-zones"];

export function loadGearData(): void {
  for (const name of DATA_SCRIPTS) {
    runPublicScript("data/" + name + ".js");
  }
  window.FOREVER_ITEMS = itemsInGame(window.FOREVER_ITEMS, window.FOREVER_ITEM_SCAN, window.FOREVER_LATER_ITEMS);
}
