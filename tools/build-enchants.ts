import type { Recipe } from "../web/src/crafting-plan.ts";
import type { CountedEffect, EnchantData, EnchantEffect, EnchantFit, Stats } from "../web/src/types.ts";
import { APPLY_AURA, MAGIC_SCHOOLS, MANA, MOD_ATTACK_POWER, MOD_DAMAGE_DONE, MOD_HEALING_DONE, MOD_RANGED_ATTACK_POWER, MOD_STAT, SPEED_AURAS, STAT_KEYS, gameEffectFiles, gameEffectsByItem, groupBy, procEntry, procRate, spellReader } from "./build-item-effects.ts";
import type { GameEffectFiles } from "./build-item-effects.ts";
import { publicData, writePublicData } from "./public-data.ts";
import { latestBuild, wagoTable } from "./wago.ts";
import type { WagoRow } from "./wago.ts";
import { simulatorDatabase } from "./wowsims.ts";
import type { SimulatorEnchant, SimulatorProc, SimulatorProcRate } from "./wowsims.ts";

export interface EnchantFiles extends GameEffectFiles {
  enchantments: WagoRow[];
  spellNames: WagoRow[];
  equippedItems: WagoRow[];
  targetRestrictions: WagoRow[];
  skillAbilities: WagoRow[];
  sparseItems: WagoRow[];
}

type RowsBySpell = Map<string, WagoRow[]>;

type School = [number, string];

interface PlacedEnchant {
  enchantId: number;
  fit: number;
}

type PlacedEnchantOf = (spellId: string) => PlacedEnchant | null;

type ProcOf = (enchantId: string, spellId: string) => CountedEffect | null;

const OUTPUT_FILE = "enchants.js";
const ENCHANTING = "Enchanting";
const PERMANENT_ENCHANT = "53";
const EFFECT_POSITIONS = [0, 1, 2];
const PROC_SPELL = "1";
const WEAPON_DAMAGE = "2";
const EQUIP_SPELL = "3";
const RESISTANCE = "4";
const STAT = "5";
const ARMOR = "ARMOR";
const PROCS_PER_MINUTE = 1;
const PERCENT_CHANCE = 2;
const ANY_CREATURE = "0";
const TRADEABLE_BINDINGS = ["0", "2", "3"];

const GAME_STATS: Record<string, string> = {
  "3": "AGILITY", "4": "STRENGTH", "5": "INTELLECT", "6": "SPIRIT", "7": "STAMINA",
  "12": "DEFENSE_SKILL_RATING", "13": "DODGE_RATING", "14": "PARRY_RATING", "15": "BLOCK_RATING",
  "31": "HIT_RATING", "32": "CRIT_RATING", "36": "HASTE_RATING", "37": "EXPERTISE_RATING",
  "38": "ATTACK_POWER", "39": "RANGED_ATTACK_POWER", "41": "SPELL_HEALING_DONE", "42": "SPELL_DAMAGE_DONE",
  "43": "MANA_REGENERATION", "45": "SPELL_POWER", "46": "HEALTH_REGEN", "47": "SPELL_PENETRATION", "48": "BLOCK_VALUE",
  "50": ARMOR, "51": "FIRE_RESISTANCE", "52": "FROST_RESISTANCE", "54": "SHADOW_RESISTANCE", "55": "NATURE_RESISTANCE", "56": "ARCANE_RESISTANCE",
  "83": "BONUS_STAT_PHYSICAL_DAMAGE_DONE", "84": "BONUS_STAT_HOLY_DAMAGE_DONE", "85": "BONUS_STAT_FIRE_DAMAGE_DONE", "86": "BONUS_STAT_NATURE_DAMAGE_DONE",
  "87": "BONUS_STAT_FROST_DAMAGE_DONE", "88": "BONUS_STAT_SHADOW_DAMAGE_DONE", "89": "BONUS_STAT_ARCANE_DAMAGE_DONE"
};

const RESISTANCE_SCHOOLS: School[] = [
  [1, ARMOR], [4, "FIRE_RESISTANCE"], [8, "NATURE_RESISTANCE"], [16, "FROST_RESISTANCE"], [32, "SHADOW_RESISTANCE"], [64, "ARCANE_RESISTANCE"]
];
const DAMAGE_SCHOOLS: School[] = [
  [1, "BONUS_STAT_PHYSICAL_DAMAGE_DONE"], [2, "BONUS_STAT_HOLY_DAMAGE_DONE"], [4, "BONUS_STAT_FIRE_DAMAGE_DONE"], [8, "BONUS_STAT_NATURE_DAMAGE_DONE"],
  [16, "BONUS_STAT_FROST_DAMAGE_DONE"], [32, "BONUS_STAT_SHADOW_DAMAGE_DONE"], [64, "BONUS_STAT_ARCANE_DAMAGE_DONE"]
];

const ALL_STATS = "-1";
const MOD_RESISTANCE = ["22", "674"];
const MOD_SKILL = "30";
const DEFENSE_SKILL = "95";
const MOD_POWER_REGENERATION = "85";
const HIT_AURAS = ["54", "55"];
const RATING_PER_PERCENT = 10;
const ONE_STAT_AURAS: Record<string, string> = Object.assign({
  [MOD_ATTACK_POWER]: "ATTACK_POWER",
  [MOD_RANGED_ATTACK_POWER]: "RANGED_ATTACK_POWER",
  [MOD_HEALING_DONE]: "SPELL_HEALING_DONE",
  "274": "BLOCK_VALUE",
  "342": "ATTACK_SPEED_PERCENT"
}, SPEED_AURAS);

const EQUAL_STATS = [
  { first: "SPELL_DAMAGE_DONE", second: "SPELL_HEALING_DONE", both: "SPELL_POWER", perPoint: 1 },
  { first: "ATTACK_POWER", second: "RANGED_ATTACK_POWER", both: "ATTACK_POWER", perPoint: 1 },
  { first: "MELEE_SPEED_PERCENT", second: "RANGED_SPEED_PERCENT", both: "ATTACK_SPEED_PERCENT", perPoint: 1 },
  { first: "ATTACK_SPEED_PERCENT", second: "CASTING_SPEED_PERCENT", both: "HASTE_RATING", perPoint: RATING_PER_PERCENT }
];

const WEAPON_CLASS = "2";
const ARMOR_CLASS = "4";
const SHIELD = "SHIELD";
const SHIELD_SUBCLASS = 64;
const ARMOR_SLOTS: Record<number, string> = { 1: "HEAD", 2: "NECK", 3: "SHOULDER", 5: "CHEST", 6: "WAIST", 7: "LEGS", 8: "FEET", 9: "WRIST", 10: "HAND", 14: SHIELD, 16: "CLOAK", 20: "ROBE", 23: "HOLDABLE" };
const ARMOR_SUBCLASSES: Record<number, string> = { 0: "Miscellaneous", 1: "Cloth", 2: "Leather", 3: "Mail", 4: "Plate" };
const WEAPON_KINDS: { slots: string[]; subclasses: Record<number, string> }[] = [
  { slots: ["WEAPON", "WEAPONMAINHAND", "WEAPONOFFHAND"], subclasses: { 0: "Axe", 4: "Mace", 7: "Sword", 13: "Fist Weapon", 14: "Miscellaneous", 15: "Dagger" } },
  { slots: ["TWOHWEAPON"], subclasses: { 1: "Axe", 5: "Mace", 6: "Polearm", 8: "Sword", 10: "Staff", 20: "Fishing Pole" } },
  { slots: ["RANGED"], subclasses: { 2: "Bow" } },
  { slots: ["RANGEDRIGHT"], subclasses: { 3: "Gun", 18: "Crossbow", 19: "Wand" } },
  { slots: ["THROWN"], subclasses: { 16: "Thrown" } }
];

const OWN_POINTS = /\$k([123])/g;
const SPELL_POINTS = /\$(\d+)[sSmM](\d)/g;
const NEXT_IN_LIST = /, | (?:and|&) (?=\+)|(?<=\d%?) (?:and|&) |(?<=\d%?)\/(?=[A-Z])/;
const AMOUNT_FIRST = /^\+(\d+%?) ([A-Z].*)$/;

function addAmount(amounts: Stats, stat: string, amount: number): void {
  amounts[stat] = (amounts[stat] || 0) + amount;
}

function addSchools(amounts: Stats, schools: School[], mask: number, amount: number): void {
  for (const [school, stat] of schools) {
    if ((mask & school) !== 0) {
      addAmount(amounts, stat, amount);
    }
  }
}

function raisedStats(statIndex: string): string[] {
  if (statIndex === ALL_STATS) {
    return STAT_KEYS;
  }
  return STAT_KEYS.slice(Number(statIndex), Number(statIndex) + 1);
}

function addAura(amounts: Stats, effect: WagoRow): void {
  const aura = effect.EffectAura;
  const points = Number(effect.EffectBasePointsF);
  const target = effect.EffectMiscValue_0;
  if (aura === MOD_STAT) {
    for (const stat of raisedStats(target)) {
      addAmount(amounts, stat, points);
    }
  } else if (MOD_RESISTANCE.indexOf(aura) !== -1) {
    addSchools(amounts, RESISTANCE_SCHOOLS, Number(target), points);
  } else if (aura === MOD_DAMAGE_DONE && (Number(target) & MAGIC_SCHOOLS) === MAGIC_SCHOOLS) {
    addAmount(amounts, "SPELL_DAMAGE_DONE", points);
  } else if (aura === MOD_DAMAGE_DONE) {
    addSchools(amounts, DAMAGE_SCHOOLS, Number(target), points);
  } else if (aura === MOD_SKILL && target === DEFENSE_SKILL) {
    addAmount(amounts, "DEFENSE_SKILL_RATING", points);
  } else if (aura === MOD_POWER_REGENERATION && target === MANA) {
    addAmount(amounts, "MANA_REGENERATION", points);
  } else if (HIT_AURAS.indexOf(aura) !== -1) {
    amounts.HIT_RATING = Math.max(amounts.HIT_RATING || 0, points * RATING_PER_PERCENT);
  } else if (ONE_STAT_AURAS[aura]) {
    addAmount(amounts, ONE_STAT_AURAS[aura], points);
  }
}

function mergeEqualStats(amounts: Stats): void {
  for (const merge of EQUAL_STATS) {
    const amount = amounts[merge.first];
    if (amount !== undefined && amount === amounts[merge.second]) {
      delete amounts[merge.first];
      delete amounts[merge.second];
      amounts[merge.both] = amount * merge.perPoint;
    }
  }
}

function raisedAmounts(enchantment: WagoRow, spellEffects: RowsBySpell): Stats {
  const amounts: Stats = {};
  for (const position of EFFECT_POSITIONS) {
    const kind = enchantment["Effect_" + position];
    const target = enchantment["EffectArg_" + position];
    const points = Number(enchantment["EffectPointsMin_" + position]);
    if (kind === STAT && GAME_STATS[target]) {
      addAmount(amounts, GAME_STATS[target], points);
    } else if (kind === RESISTANCE) {
      addSchools(amounts, RESISTANCE_SCHOOLS, 1 << Number(target), points);
    } else if (kind === EQUIP_SPELL) {
      for (const effect of spellEffects.get(target) || []) {
        if (APPLY_AURA.indexOf(effect.Effect) !== -1) {
          addAura(amounts, effect);
        }
      }
    }
  }
  mergeEqualStats(amounts);
  return amounts;
}

function addedWeaponDamage(enchantment: WagoRow): number {
  let damage = 0;
  for (const position of EFFECT_POSITIONS) {
    if (enchantment["Effect_" + position] === WEAPON_DAMAGE) {
      damage += Number(enchantment["EffectPointsMin_" + position]);
    }
  }
  return damage;
}

function simulatorProc(procRate: SimulatorProcRate): SimulatorProc {
  if (procRate.kind === PROCS_PER_MINUTE) {
    return { ppm: procRate.rate, icdMs: procRate.icdMs };
  }
  if (procRate.kind === PERCENT_CHANCE) {
    return { procChance: procRate.rate / 100, icdMs: procRate.icdMs };
  }
  return {};
}

function procRates(simulatorEnchants: SimulatorEnchant[]): Map<string, CountedEffect> {
  const rates = new Map<string, CountedEffect>();
  for (const enchant of simulatorEnchants) {
    const rate = enchant.procRate && procRate(simulatorProc(enchant.procRate));
    if (rate) {
      rates.set(String(enchant.effectId), rate);
    }
  }
  return rates;
}

function oneCreatureTypeSpells(targetRestrictions: WagoRow[]): Set<string> {
  const spellIds = new Set<string>();
  for (const row of targetRestrictions) {
    if (row.TargetCreatureType !== ANY_CREATURE) {
      spellIds.add(row.SpellID);
    }
  }
  return spellIds;
}

function procReader(files: EnchantFiles, simulatorEnchants: SimulatorEnchant[]): ProcOf {
  const spellOutcome = spellReader(files.spellEffects, files.spellMiscs, files.spellDurations);
  const rates = procRates(simulatorEnchants);
  const limitedSpells = oneCreatureTypeSpells(files.targetRestrictions);
  return function procOf(enchantId, spellId) {
    const rate = rates.get(enchantId);
    if (rate === undefined || limitedSpells.has(spellId)) {
      return null;
    }
    return procEntry(spellOutcome(spellId), rate);
  };
}

function enchantProc(enchantment: WagoRow, procOf: ProcOf): CountedEffect | null {
  for (const position of EFFECT_POSITIONS) {
    if (enchantment["Effect_" + position] === PROC_SPELL) {
      return procOf(enchantment.ID, enchantment["EffectArg_" + position]);
    }
  }
  return null;
}

function amountLast(part: string): string {
  return part.replace(AMOUNT_FIRST, "$2 +$1");
}

function withAmounts(enchantment: WagoRow, spellEffects: RowsBySpell): string {
  function ownPoints(_match: string, position: string): string {
    return enchantment["EffectPointsMin_" + (Number(position) - 1)];
  }
  function spellPoints(match: string, spellId: string, position: string): string {
    for (const effect of spellEffects.get(spellId) || []) {
      if (Number(effect.EffectIndex) === Number(position) - 1) {
        return String(Number(effect.EffectBasePointsF));
      }
    }
    return match;
  }
  return enchantment.Name_lang.replace(OWN_POINTS, ownPoints).replace(SPELL_POINTS, spellPoints);
}

function enchantText(enchantment: WagoRow, spellEffects: RowsBySpell, spellNames: Map<string, string>): string {
  const text = withAmounts(enchantment, spellEffects);
  if (text.includes("$")) {
    return spellNames.get(enchantment.EffectArg_0) || "";
  }
  return text.split(NEXT_IN_LIST).map(amountLast).join(", ");
}

function enchantEffect(enchantment: WagoRow, spellEffects: RowsBySpell, spellNames: Map<string, string>, procOf: ProcOf): EnchantEffect {
  const effect: EnchantEffect = { text: enchantText(enchantment, spellEffects, spellNames) };
  const { ARMOR: armor, ...stats } = raisedAmounts(enchantment, spellEffects);
  const weaponDamage = addedWeaponDamage(enchantment);
  const proc = enchantProc(enchantment, procOf);
  if (Object.keys(stats).length > 0) {
    effect.stats = stats;
  }
  if (armor) {
    effect.armor = armor;
  }
  if (weaponDamage > 0) {
    effect.weaponDamage = weaponDamage;
  }
  if (proc !== null) {
    effect.proc = proc;
  }
  return effect;
}

function enchantsBySpell(spellEffects: WagoRow[]): Map<string, string> {
  const enchants = new Map<string, string>();
  for (const effect of spellEffects) {
    if (effect.Effect === PERMANENT_ENCHANT) {
      enchants.set(effect.SpellID, effect.EffectMiscValue_0);
    }
  }
  return enchants;
}

function namesOfBits(mask: number, names: Record<number, string>): string[] {
  const chosen: string[] = [];
  for (const bit of Object.keys(names)) {
    if ((mask & (1 << Number(bit))) !== 0) {
      chosen.push(names[Number(bit)]);
    }
  }
  return chosen;
}

function weaponFit(subclassMask: number): EnchantFit[] {
  const alternatives: EnchantFit[] = [];
  for (const kind of WEAPON_KINDS) {
    const subclasses = namesOfBits(subclassMask, kind.subclasses);
    if (subclasses.length > 0) {
      alternatives.push({ slots: kind.slots, subclasses: subclasses });
    }
  }
  return alternatives;
}

function armorFit(slotMask: number, subclassMask: number): EnchantFit[] {
  const slots = namesOfBits(slotMask, ARMOR_SLOTS);
  if (slots.length === 0 && (subclassMask & SHIELD_SUBCLASS) !== 0) {
    return [{ slots: [SHIELD] }];
  }
  if (slots.length === 0) {
    return [];
  }
  const subclasses = namesOfBits(subclassMask, ARMOR_SUBCLASSES);
  if (subclasses.length === 0) {
    return [{ slots: slots }];
  }
  return [{ slots: slots, subclasses: subclasses }];
}

function spellFit(row: WagoRow | undefined): EnchantFit[] {
  if (row !== undefined && row.EquippedItemClass === WEAPON_CLASS) {
    return weaponFit(Number(row.EquippedItemSubclass));
  }
  if (row !== undefined && row.EquippedItemClass === ARMOR_CLASS) {
    return armorFit(Number(row.EquippedItemInvTypes), Number(row.EquippedItemSubclass));
  }
  return [];
}

function fitPosition(fits: EnchantFit[][], fit: EnchantFit[]): number {
  const text = JSON.stringify(fit);
  function isSameFit(known: EnchantFit[]): boolean {
    return JSON.stringify(known) === text;
  }
  const position = fits.findIndex(isSameFit);
  if (position !== -1) {
    return position;
  }
  fits.push(fit);
  return fits.length - 1;
}

function rowsById(rows: WagoRow[], key: string): Map<string, WagoRow> {
  return new Map(rows.map(function byId(row): [string, WagoRow] {
    return [row[key], row];
  }));
}

function placedEnchantReader(enchants: Map<string, string>, equippedItems: WagoRow[], fits: EnchantFit[][]): PlacedEnchantOf {
  const equippedBySpell = rowsById(equippedItems, "SpellID");
  return function placedEnchant(spellId) {
    const enchantId = enchants.get(spellId);
    const fit = spellFit(equippedBySpell.get(spellId));
    if (enchantId === undefined || fit.length === 0) {
      return null;
    }
    return { enchantId: Number(enchantId), fit: fitPosition(fits, fit) };
  };
}

function isEnchanting(recipe: Recipe): boolean {
  return recipe.profession === ENCHANTING;
}

function recipeEnchants(recipes: Recipe[], skillAbilities: WagoRow[], placedEnchant: PlacedEnchantOf): EnchantData["recipes"] {
  const abilities = rowsById(skillAbilities, "ID");
  const enchants: EnchantData["recipes"] = {};
  for (const recipe of recipes.filter(isEnchanting)) {
    const ability = abilities.get(String(recipe.id));
    const placed = ability && placedEnchant(ability.Spell);
    if (placed) {
      enchants[recipe.id] = [placed.enchantId, placed.fit];
    }
  }
  return enchants;
}

function itemEnchants(recipes: Recipe[], files: EnchantFiles, placedEnchant: PlacedEnchantOf): EnchantData["items"] {
  const effectsByItem = gameEffectsByItem(files.itemEffects, files.itemEffectLinks);
  const sparseItems = rowsById(files.sparseItems, "ID");
  const enchants: EnchantData["items"] = {};
  for (const recipe of recipes) {
    const item = sparseItems.get(String(recipe.itemId));
    if (recipe.itemId === null || item === undefined || TRADEABLE_BINDINGS.indexOf(item.Bonding) === -1) {
      continue;
    }
    for (const effect of effectsByItem.get(item.ID) || []) {
      const placed = placedEnchant(effect.SpellID);
      if (placed !== null) {
        enchants[recipe.itemId] = [placed.enchantId, placed.fit, Number(item.RequiredLevel)];
      }
    }
  }
  return enchants;
}

function enchantEffects(files: EnchantFiles, enchantIds: Set<string>, simulatorEnchants: SimulatorEnchant[]): EnchantData["effects"] {
  const spellEffects = groupBy(files.spellEffects, "SpellID");
  const procOf = procReader(files, simulatorEnchants);
  const spellNames = new Map(files.spellNames.map(function byId(row): [string, string] {
    return [row.ID, row.Name_lang];
  }));
  const effects: EnchantData["effects"] = {};
  for (const enchantment of files.enchantments) {
    if (enchantIds.has(enchantment.ID)) {
      effects[enchantment.ID] = enchantEffect(enchantment, spellEffects, spellNames, procOf);
    }
  }
  return effects;
}

export function enchantData(files: EnchantFiles, recipes: Recipe[], simulatorEnchants: SimulatorEnchant[]): EnchantData {
  const enchants = enchantsBySpell(files.spellEffects);
  const fits: EnchantFit[][] = [];
  const placedEnchant = placedEnchantReader(enchants, files.equippedItems, fits);
  return {
    effects: enchantEffects(files, new Set(enchants.values()), simulatorEnchants),
    recipes: recipeEnchants(recipes, files.skillAbilities, placedEnchant),
    items: itemEnchants(recipes, files, placedEnchant),
    fits: fits
  };
}

export function isValuedEnchant(effect: EnchantEffect): boolean {
  return Object.keys(effect).length > 1;
}

function hasProc(effect: EnchantEffect): boolean {
  return effect.proc !== undefined;
}

async function enchantFiles(build: string): Promise<EnchantFiles> {
  return Object.assign(await gameEffectFiles(), {
    enchantments: await wagoTable("SpellItemEnchantment", build),
    spellNames: await wagoTable("SpellName", build),
    equippedItems: await wagoTable("SpellEquippedItems", build),
    targetRestrictions: await wagoTable("SpellTargetRestrictions", build),
    skillAbilities: await wagoTable("SkillLineAbility", build),
    sparseItems: await wagoTable("ItemSparse", build)
  });
}

async function main(): Promise<void> {
  const build = await latestBuild();
  const simulator = await simulatorDatabase();
  const data = enchantData(await enchantFiles(build), publicData("recipes.js", "FOREVER_RECIPES"), simulator.enchants || []);
  const effects = Object.values(data.effects);
  const recipeCount = Object.keys(data.recipes).length;
  const itemCount = Object.keys(data.items).length;
  if (recipeCount === 0 || itemCount === 0 || !effects.some(hasProc)) {
    throw new Error("The game files and wowsims give no enchanting recipe, no kit or scope, or no proc rate: " + OUTPUT_FILE + " is not written");
  }
  writePublicData(OUTPUT_FILE, { FOREVER_ENCHANTS: data });
  console.log("Build " + build + ": " + effects.length + " enchants, " + effects.filter(isValuedEnchant).length + " with a value, " + recipeCount + " enchanting recipes, " + itemCount + " kits and scopes, " + data.fits.length + " kinds of gear");
}

if (import.meta.main) {
  await main();
}
