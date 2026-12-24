import type { Recipe } from "../web/src/crafting-plan.ts";
import type { Item } from "../web/src/types.ts";
import { latestBuild, wagoTable } from "./wago.ts";
import type { WagoRow } from "./wago.ts";
import { publicData, writePublicData } from "./public-data.ts";

const OUTPUT_FILE = "vendor-reputations.js";
const ANY_FACTION = "0";
const HONORED = 5;
const REVERED = 6;
const EXALTED = 7;
const ALTERAC_VALLEY_ITEMS: [number, number[]][] = [
  [HONORED, [19083, 19084, 19085, 19086, 19087, 19088, 19089, 19090, 19091, 19092, 19093, 19094, 19095, 19096, 19097, 19098]],
  [REVERED, [19099, 19100, 19101, 19102, 19103, 19104]],
  [EXALTED, [19308, 19309, 19310, 19311, 19312, 19315, 19321, 19323, 19324, 19325, 21563]]
];

interface VendorReputations {
  items: Record<string, number>;
  templates: Record<string, [number, string]>;
  patterns: Record<string, [number, number]>;
  pvpRanked: number[];
}

function patternStandings(recipes: Recipe[], sparseRows: WagoRow[]): Record<string, [number, number]> {
  const patternIds = new Set<string>();
  for (const recipe of recipes) {
    if (recipe.teachingItemId) {
      patternIds.add(String(recipe.teachingItemId));
    }
  }
  const standings: Record<string, [number, number]> = {};
  for (const row of sparseRows) {
    if (patternIds.has(row.ID) && Number(row.MinReputation) > 0 && row.MinFactionID !== ANY_FACTION) {
      standings[row.ID] = [Number(row.MinFactionID), Number(row.MinReputation)];
    }
  }
  return standings;
}

function alteracValleyStanding(itemId: string): number {
  for (const [standing, itemIds] of ALTERAC_VALLEY_ITEMS) {
    if (itemIds.includes(Number(itemId))) {
      return standing;
    }
  }
  return 0;
}

function standingsFromVendor(items: Item[], sparseRows: WagoRow[]): Record<string, number> {
  const withoutRequirement = new Set<string>();
  for (const item of items) {
    if (!item.reputationRequirement) {
      withoutRequirement.add(String(item.id));
    }
  }
  const standings: Record<string, number> = {};
  for (const row of sparseRows) {
    const standing = Number(row.MinReputation) || alteracValleyStanding(row.ID);
    if (withoutRequirement.has(row.ID) && standing > 0 && row.MinFactionID === ANY_FACTION) {
      standings[row.ID] = standing;
    }
  }
  return standings;
}

function itemsForPvpRanks(items: Item[], sparseRows: WagoRow[]): number[] {
  const ranked = new Set<number>();
  for (const row of sparseRows) {
    if (Number(row.RequiredPVPRank) > 0) {
      ranked.add(Number(row.ID));
    }
  }
  return items.map(function idOf(item) {
    return item.id;
  }).filter(function needsRank(itemId) {
    return ranked.has(itemId);
  });
}

function reputationFactions(templateRows: WagoRow[], factionRows: WagoRow[]): Record<string, [number, string]> {
  const names = new Map<string, string>();
  for (const row of factionRows) {
    if (Number(row.ReputationIndex) >= 0) {
      names.set(row.ID, row.Name_lang);
    }
  }
  const templates: Record<string, [number, string]> = {};
  for (const row of templateRows) {
    const name = names.get(row.Faction);
    if (name !== undefined) {
      templates[row.ID] = [Number(row.Faction), name];
    }
  }
  return templates;
}

export function vendorReputations(items: Item[], recipes: Recipe[], sparseRows: WagoRow[], templateRows: WagoRow[], factionRows: WagoRow[]): VendorReputations {
  return { items: standingsFromVendor(items, sparseRows), templates: reputationFactions(templateRows, factionRows), patterns: patternStandings(recipes, sparseRows), pvpRanked: itemsForPvpRanks(items, sparseRows) };
}

async function main(): Promise<void> {
  const build = await latestBuild();
  const reputations = vendorReputations(publicData("items.js", "FOREVER_ITEMS"), publicData("recipes.js", "FOREVER_RECIPES"), await wagoTable("ItemSparse", build), await wagoTable("FactionTemplate", build), await wagoTable("Faction", build));
  writePublicData(OUTPUT_FILE, { FOREVER_VENDOR_REPUTATIONS: reputations });
  console.log("Wrote the vendor's standing for " + Object.keys(reputations.items).length + " items, " + Object.keys(reputations.templates).length + " vendor factions and the standing " + Object.keys(reputations.patterns).length + " patterns need, and " + reputations.pvpRanked.length + " items that need a PvP rank, to web/public/data/" + OUTPUT_FILE);
}

if (import.meta.main) {
  main().catch(function reportFailure(error) {
    console.error(error);
    process.exit(1);
  });
}
