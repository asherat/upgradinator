import type { BossDrops, CountedEffect, GameRules, GuideDungeon, Item, ItemScan, MapZone, ZoneGuide } from "./types.ts";
import type { Recipe } from "./crafting-plan.ts";
import type { FavorItem } from "./craft-learning.ts";
import type { ItemLimits } from "./item-limits.ts";
import type { TrainingCosts } from "./profession-recipes.ts";
import type { Tools } from "./profession-tools.ts";

declare global {
  interface Window {
    GAME_RULES: GameRules;
    FOREVER_ITEMS: Item[];
    FOREVER_ITEM_SCAN?: ItemScan;
    FOREVER_LATER_ITEMS?: number[];
    FOREVER_ITEM_EFFECTS?: Record<string, Record<string, CountedEffect>>;
    FOREVER_CRAFTING_ITEMS: Record<string, { name: string; quality: string; icon: number | null; vendorPrice?: number; bindOnPickup?: boolean; teachesRank?: [number, number] }>;
    FOREVER_RECIPES: Recipe[];
    FOREVER_RECIPE_LEVELS: Record<string, [number, number, number, number]>;
    FOREVER_RECIPE_NAMES: Record<string, string>;
    FOREVER_TOOLS: Tools;
    FOREVER_ELITE_QUEST_IDS: number[];
    FOREVER_VENDOR_LIMITS: Record<string, Record<string, number>>;
    FOREVER_STACK_SIZES?: Record<string, number>;
    FOREVER_RACE_BITS?: Record<string, number>;
    FOREVER_ITEM_SETS?: { items: Record<string, number>; sets: Record<string, [string, number[]]> };
    FOREVER_ITEM_LIMITS?: ItemLimits;
    FOREVER_CRAFT_PRODUCTS?: Record<string, [number, number, number, string]>;
    FOREVER_TRAINING_COSTS?: TrainingCosts;
    FOREVER_FAVOR_ITEMS?: Record<string, FavorItem>;
    FOREVER_VENDOR_REPUTATIONS?: { items: Record<string, number>; templates: Record<string, [number, string]>; patterns?: Record<string, [number, number]>; pvpRanked?: number[] };
    FOREVER_REPUTATIONS?: Record<string, { id: number; side: string | null }>;
    FOREVER_DUNGEONS: GuideDungeon[];
    ZONE_GUIDE: ZoneGuide;
    FOREVER_MAPS: { zones: Record<string, MapZone>; continents: Record<string, { uiMapId: number }> };
    FOREVER_ZONES: Record<string, string>;
    FOREVER_NPC_ZONES?: Record<string, number>;
    FOREVER_NPC_NAMES?: Record<string, string>;
    FOREVER_BOSS_DROPS?: BossDrops[];
    showDirectoryPicker?: (options: { id: string; mode: string }) => Promise<FileSystemDirectoryHandle>;
  }

}

export function exposeForDebugging(module: Record<string, unknown>): void {
  Object.assign(window, module);
}
