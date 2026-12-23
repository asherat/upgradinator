import type { Recipe } from "../web/src/crafting-plan.ts";
import type { Item } from "../web/src/types.ts";
import { latestBuild, wagoTable } from "./wago.ts";
import type { WagoRow } from "./wago.ts";
import { publicData, writePublicData } from "./public-data.ts";

const OUTPUT_FILE = "vendor-reputations.js";
const ANY_FACTION = "0";

interface VendorReputations {
  items: Record<string, number>;
  templates: Record<string, [number, string]>;
  patterns: Record<string, [number, number]>;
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

function standingsFromVendor(items: Item[], sparseRows: WagoRow[]): Record<string, number> {
  const withoutRequirement = new Set<string>();
  for (const item of items) {
    if (!item.reputationRequirement) {
      withoutRequirement.add(String(item.id));
    }
  }
  const standings: Record<string, number> = {};
  for (const row of sparseRows) {
    if (withoutRequirement.has(row.ID) && Number(row.MinReputation) > 0 && row.MinFactionID === ANY_FACTION) {
      standings[row.ID] = Number(row.MinReputation);
    }
  }
  return standings;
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
  return { items: standingsFromVendor(items, sparseRows), templates: reputationFactions(templateRows, factionRows), patterns: patternStandings(recipes, sparseRows) };
}

async function main(): Promise<void> {
  const build = await latestBuild();
  const reputations = vendorReputations(publicData("items.js", "FOREVER_ITEMS"), publicData("recipes.js", "FOREVER_RECIPES"), await wagoTable("ItemSparse", build), await wagoTable("FactionTemplate", build), await wagoTable("Faction", build));
  writePublicData(OUTPUT_FILE, { FOREVER_VENDOR_REPUTATIONS: reputations });
  console.log("Wrote the vendor's standing for " + Object.keys(reputations.items).length + " items, " + Object.keys(reputations.templates).length + " vendor factions and the standing " + Object.keys(reputations.patterns).length + " patterns need to web/public/data/" + OUTPUT_FILE);
}

if (import.meta.main) {
  main().catch(function reportFailure(error) {
    console.error(error);
    process.exit(1);
  });
}
