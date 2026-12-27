import type { CountedEffect, Item } from "../web/src/types.ts";
import { latestBuild, wagoTable } from "./wago.ts";
import type { WagoRow } from "./wago.ts";
import { simulatorDatabase } from "./wowsims.ts";
import type { SimulatorDatabase, SimulatorItem, SimulatorItemEffect, SimulatorProc } from "./wowsims.ts";
import { publicData, writePublicData } from "./public-data.ts";

export interface GameEffectFiles {
  spellEffects: WagoRow[];
  spellMiscs: WagoRow[];
  spellDurations: WagoRow[];
  itemEffects: WagoRow[];
  itemEffectLinks: WagoRow[];
}

type CountedItemEffects = Record<string, Record<string, CountedEffect>>;

type Buff = NonNullable<CountedEffect["buffs"]>[number];

interface SpellOutcome {
  damage: number;
  weaponHits: number;
  mana: number;
  buffs: Buff[];
}

type SpellOutcomeOf = (spellId: string | number) => SpellOutcome;

type ProcEffect = SimulatorItemEffect & { proc: SimulatorProc };

const OUTPUT_FILE = "item-effects.js";
const MILLISECONDS_PER_SECOND = 1000;
const TRIGGER_DEPTH = 2;
const SCHOOL_DAMAGE = "2";
export const APPLY_AURA = ["6", "27", "35"];
const HEALTH_LEECH = "9";
const ENERGIZE = "30";
export const MANA = "0";
const ON_USE = "0";
export const MOD_DAMAGE_DONE = "13";
export const MOD_HEALING_DONE = "135";
export const MAGIC_SCHOOLS = 126;
const EXTRA_ATTACKS = "19";
const TRIGGER_SPELL = "64";
const WEAPON_DAMAGE = ["17", "58", "121"];
const WEAPON_PERCENT_DAMAGE = "31";
const PERIODIC_DAMAGE = "3";
const PERIODIC_TRIGGER = "23";
export const MOD_STAT = "29";
export const MOD_ATTACK_POWER = "99";
export const MOD_RANGED_ATTACK_POWER = "124";
export const SPEED_AURAS: Record<string, string> = { "319": "MELEE_SPEED_PERCENT", "140": "RANGED_SPEED_PERCENT", "65": "CASTING_SPEED_PERCENT" };
const MOST_SPEED_PERCENT = 1000;
const TARGET_SELF = "1";
export const STAT_KEYS = ["STRENGTH", "AGILITY", "STAMINA", "INTELLECT", "SPIRIT"];
const CHANCE_ON_HIT = "Chance on hit";
const USE = "Use:";
const EQUIP_STATS = [
  { pattern: /^Equip: \+(\d+) Attack Power\.(?: This effect|$)/, stat: "ATTACK_POWER" },
  { pattern: /^Equip: Increases damage and healing done by magical spells and effects by up to (\d+)\./, stat: "SPELL_POWER" },
  { pattern: /^Equip: Your spells pierce (\d+) Magical Resistances\./, stat: "SPELL_PENETRATION" },
  { pattern: /^Equip: Restores (\d+) Mana per 5 sec\./, stat: "MANA_REGENERATION" },
  { pattern: /^Equip: Increase the Spirit of nearby party members by (\d+)\./, stat: "SPIRIT" }
];
const FERAL_ATTACK_POWER = /^Equip: \+(\d+) Attack Power in Cat, Bear, and Dire Bear forms only\./;
const WEAPON_HIT_DAMAGE = /^Equip: Adds (\d+) \w+ damage to your (?:weapon|melee) attacks?\./;
const MELEE_CHANCE_DAMAGE = /^Equip: (\d+)% chance of dealing (\d+) to (\d+) \w+ damage on a successful melee attack\./;

export function groupBy(rows: WagoRow[], key: string): Map<string, WagoRow[]> {
  const groups = new Map<string, WagoRow[]>();
  for (const row of rows) {
    const list = groups.get(row[key]) || [];
    list.push(row);
    groups.set(row[key], list);
  }
  return groups;
}

function oneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

export function spellReader(effects: WagoRow[], miscs: WagoRow[], durations: WagoRow[]): SpellOutcomeOf {
  const effectsBySpell = groupBy(effects, "SpellID");
  const durationIndexBySpell = new Map<string, string>();
  for (const misc of miscs) {
    durationIndexBySpell.set(misc.SpellID, misc.DurationIndex);
  }
  const durationById = new Map<string, number>();
  for (const duration of durations) {
    durationById.set(duration.ID, Number(duration.Duration));
  }
  function durationMilliseconds(spellId: string): number {
    return durationById.get(durationIndexBySpell.get(spellId) || "") || 0;
  }
  function readSpell(spellId: string, depth: number, outcome: SpellOutcome, times: number): SpellOutcome {
    const triggers: string[] = [];
    for (const effect of effectsBySpell.get(String(spellId)) || []) {
      const points = Number(effect.EffectBasePointsF);
      if (effect.Effect === SCHOOL_DAMAGE || effect.Effect === HEALTH_LEECH) {
        outcome.damage += points * times;
      } else if (effect.Effect === EXTRA_ATTACKS) {
        outcome.weaponHits += points * times;
      } else if (WEAPON_DAMAGE.indexOf(effect.Effect) !== -1) {
        outcome.weaponHits += times;
        outcome.damage += points * times;
      } else if (effect.Effect === WEAPON_PERCENT_DAMAGE) {
        outcome.weaponHits += points / 100 * times;
      } else if (effect.Effect === ENERGIZE && effect.EffectMiscValue_0 === MANA && effect.ImplicitTarget_0 === TARGET_SELF && points > 0) {
        outcome.mana += points * times;
      } else if (effect.Effect === TRIGGER_SPELL) {
        triggers.push(effect.EffectTriggerSpell);
      } else if (APPLY_AURA.indexOf(effect.Effect) !== -1) {
        readAura(effect, spellId, points, outcome, depth, times);
      }
    }
    if (outcome.damage === 0 && outcome.buffs.length === 0 && outcome.weaponHits === 0 && depth < TRIGGER_DEPTH) {
      for (const triggered of triggers) {
        readSpell(triggered, depth + 1, outcome, times);
      }
    }
    return outcome;
  }
  function readAura(effect: WagoRow, spellId: string, points: number, outcome: SpellOutcome, depth: number, times: number): void {
    const seconds = durationMilliseconds(String(spellId)) / MILLISECONDS_PER_SECOND;
    const ticks = Math.floor(seconds * MILLISECONDS_PER_SECOND / Number(effect.EffectAuraPeriod));
    if (effect.EffectAura === PERIODIC_DAMAGE && Number(effect.EffectAuraPeriod) > 0) {
      outcome.damage += points * ticks * times;
      return;
    }
    if (effect.EffectAura === PERIODIC_TRIGGER && Number(effect.EffectAuraPeriod) > 0 && depth < TRIGGER_DEPTH) {
      readSpell(effect.EffectTriggerSpell, depth + 1, outcome, ticks * times);
      return;
    }
    if (points <= 0 || effect.ImplicitTarget_0 !== TARGET_SELF || seconds <= 0) {
      return;
    }
    if (effect.EffectAura === MOD_STAT && STAT_KEYS[Number(effect.EffectMiscValue_0)]) {
      outcome.buffs.push({ stat: STAT_KEYS[Number(effect.EffectMiscValue_0)], amount: points, seconds: seconds });
    } else if (effect.EffectAura === MOD_ATTACK_POWER) {
      outcome.buffs.push({ stat: "ATTACK_POWER", amount: points, seconds: seconds });
    } else if (effect.EffectAura === MOD_RANGED_ATTACK_POWER) {
      outcome.buffs.push({ stat: "RANGED_ATTACK_POWER", amount: points, seconds: seconds });
    } else if (effect.EffectAura === MOD_DAMAGE_DONE && (Number(effect.EffectMiscValue_0) & MAGIC_SCHOOLS) === MAGIC_SCHOOLS) {
      outcome.buffs.push({ stat: "SPELL_DAMAGE_DONE", amount: points, seconds: seconds });
    } else if (effect.EffectAura === MOD_HEALING_DONE) {
      outcome.buffs.push({ stat: "SPELL_HEALING_DONE", amount: points, seconds: seconds });
    } else if (SPEED_AURAS[effect.EffectAura] && points <= MOST_SPEED_PERCENT) {
      outcome.buffs.push({ stat: SPEED_AURAS[effect.EffectAura], amount: points, seconds: seconds });
    }
  }
  return function spellOutcome(spellId) {
    const outcome = readSpell(String(spellId), 0, { damage: 0, weaponHits: 0, mana: 0, buffs: [] }, 1);
    outcome.buffs = mergedAttackSpeed(mergedSpellPower(outcome.buffs));
    return outcome;
  };
}

function isSpellStat(stat: string): (buff: Buff) => boolean {
  return function hasStat(buff) {
    return buff.stat === stat;
  };
}

function isNotSpellDamageOrHealing(buff: Buff): boolean {
  return buff.stat !== "SPELL_DAMAGE_DONE" && buff.stat !== "SPELL_HEALING_DONE";
}

function isMeleeOrRangedSpeed(buff: Buff): boolean {
  return buff.stat === "MELEE_SPEED_PERCENT" || buff.stat === "RANGED_SPEED_PERCENT";
}

function isNotMeleeOrRangedSpeed(buff: Buff): boolean {
  return !isMeleeOrRangedSpeed(buff);
}

function mergedAttackSpeed(buffs: Buff[]): Buff[] {
  const melee = buffs.find(isSpellStat("MELEE_SPEED_PERCENT"));
  const ranged = buffs.find(isSpellStat("RANGED_SPEED_PERCENT"));
  if (melee === undefined || ranged === undefined || melee.amount !== ranged.amount || melee.seconds !== ranged.seconds) {
    return buffs;
  }
  return buffs.filter(isNotMeleeOrRangedSpeed).concat([{ stat: "ATTACK_SPEED_PERCENT", amount: melee.amount, seconds: melee.seconds }]);
}

function mergedSpellPower(buffs: Buff[]): Buff[] {
  const damage = buffs.find(isSpellStat("SPELL_DAMAGE_DONE"));
  const healing = buffs.find(isSpellStat("SPELL_HEALING_DONE"));
  if (damage === undefined || healing === undefined || damage.amount !== healing.amount) {
    return buffs;
  }
  return buffs.filter(isNotSpellDamageOrHealing).concat([{ stat: "SPELL_POWER", amount: damage.amount, seconds: damage.seconds }]);
}

export function procRate(proc: SimulatorProc): CountedEffect | null {
  const rate: CountedEffect = {};
  if (proc.ppm) {
    rate.ppm = proc.ppm;
  } else if (proc.procChance) {
    rate.perHit = proc.procChance;
  } else {
    return null;
  }
  if (proc.icdMs) {
    rate.icdSeconds = proc.icdMs / MILLISECONDS_PER_SECOND;
  }
  return rate;
}

export function procEntry(outcome: SpellOutcome, rate: CountedEffect): CountedEffect | null {
  const entry: CountedEffect = Object.assign({}, rate);
  if (outcome.damage > 0) {
    entry.damage = oneDecimal(outcome.damage);
  }
  if (outcome.weaponHits > 0) {
    entry.weaponHits = oneDecimal(outcome.weaponHits);
  }
  if (outcome.buffs.length > 0) {
    entry.buffs = outcome.buffs;
  }
  if (entry.damage === undefined && entry.weaponHits === undefined && entry.buffs === undefined) {
    return null;
  }
  return entry;
}

function useEntry(outcome: SpellOutcome, cooldownSeconds: number): CountedEffect | null {
  if (outcome.buffs.length === 0 && outcome.mana === 0) {
    return null;
  }
  const entry: CountedEffect = { everySeconds: cooldownSeconds };
  if (outcome.buffs.length > 0) {
    entry.buffs = outcome.buffs;
  }
  if (outcome.mana > 0) {
    entry.mana = outcome.mana;
  }
  return entry;
}

function equipEntry(effect: string, item: Item): CountedEffect | null {
  for (const rule of EQUIP_STATS) {
    const match = effect.match(rule.pattern);
    if (match !== null && (item.stats || {})[rule.stat] === undefined) {
      return { stats: { [rule.stat]: Number(match[1]) } };
    }
  }
  if (FERAL_ATTACK_POWER.test(effect)) {
    return { inStats: true };
  }
  const hit = effect.match(WEAPON_HIT_DAMAGE);
  if (hit !== null) {
    return { perHit: 1, damage: Number(hit[1]) };
  }
  const chance = effect.match(MELEE_CHANCE_DAMAGE);
  if (chance !== null) {
    return { perHit: Number(chance[1]) / 100, damage: oneDecimal((Number(chance[2]) + Number(chance[3])) / 2) };
  }
  return null;
}

function isChanceOnHit(effect: string): boolean {
  return effect.startsWith(CHANCE_ON_HIT);
}

function isUse(effect: string): boolean {
  return effect.startsWith(USE);
}

function isOnUse(itemEffect: WagoRow): boolean {
  return itemEffect.TriggerType === ON_USE && Number(itemEffect.CoolDownMSec) > 0;
}

function hasProc(itemEffect: SimulatorItemEffect): itemEffect is ProcEffect {
  return Boolean(itemEffect.proc);
}

function itemEffectEntries(item: Item, simulatorItem: SimulatorItem | undefined, gameEffects: WagoRow[], spellOutcome: SpellOutcomeOf): Record<string, CountedEffect> {
  const entries: Record<string, CountedEffect> = {};
  const useTexts = (item.effects || []).filter(isUse);
  gameEffects.filter(isOnUse).forEach(function addUse(itemEffect, position) {
    const text = useTexts[position];
    if (text === undefined) {
      return;
    }
    const entry = useEntry(spellOutcome(itemEffect.SpellID), Number(itemEffect.CoolDownMSec) / MILLISECONDS_PER_SECOND);
    if (entry !== null) {
      entries[text] = entry;
    }
  });
  const procTexts = (item.effects || []).filter(isChanceOnHit);
  const procs = ((simulatorItem && simulatorItem.itemEffects) || []).filter(hasProc);
  procs.forEach(function addProc(itemEffect, position) {
    const text = procTexts[position];
    const rate = procRate(itemEffect.proc);
    if (text === undefined || rate === null) {
      return;
    }
    const entry = procEntry(spellOutcome(itemEffect.buffId), rate);
    if (entry !== null) {
      entries[text] = entry;
    }
  });
  for (const effect of item.effects || []) {
    const entry = equipEntry(effect, item);
    if (entry !== null) {
      entries[effect] = entry;
    }
  }
  return entries;
}

export function gameEffectsByItem(itemEffects: WagoRow[], itemEffectLinks: WagoRow[]): Map<string, WagoRow[]> {
  const effectsById = new Map(itemEffects.map(function byId(row): [string, WagoRow] {
    return [row.ID, row];
  }));
  const byItem = new Map<string, WagoRow[]>();
  for (const link of itemEffectLinks) {
    const list = byItem.get(link.ItemID) || [];
    const itemEffect = effectsById.get(link.ItemEffectID);
    if (itemEffect !== undefined) {
      list.push(itemEffect);
    }
    byItem.set(link.ItemID, list);
  }
  return byItem;
}

export function countedItemEffects(items: Item[], database: SimulatorDatabase, files: GameEffectFiles): CountedItemEffects {
  const spellOutcome = spellReader(files.spellEffects, files.spellMiscs, files.spellDurations);
  const gameEffects = gameEffectsByItem(files.itemEffects, files.itemEffectLinks);
  const simulatorItems = new Map(database.items.map(function byId(item): [number, SimulatorItem] {
    return [item.id, item];
  }));
  const output: CountedItemEffects = {};
  for (const item of items) {
    if (!item.effects || item.effects.length === 0) {
      continue;
    }
    const entries = itemEffectEntries(item, simulatorItems.get(item.id), gameEffects.get(String(item.id)) || [], spellOutcome);
    if (Object.keys(entries).length > 0) {
      output[item.id] = entries;
    }
  }
  return output;
}

function countOfEffects(output: CountedItemEffects): number {
  let counted = 0;
  for (const entries of Object.values(output)) {
    counted += Object.keys(entries).length;
  }
  return counted;
}

export async function gameEffectFiles(): Promise<GameEffectFiles> {
  const build = await latestBuild();
  return {
    spellEffects: await wagoTable("SpellEffect", build),
    spellMiscs: await wagoTable("SpellMisc", build),
    spellDurations: await wagoTable("SpellDuration", build),
    itemEffects: await wagoTable("ItemEffect", build),
    itemEffectLinks: await wagoTable("ItemXItemEffect", build)
  };
}

async function main(): Promise<void> {
  const files = await gameEffectFiles();
  const output = countedItemEffects(publicData("items.js", "FOREVER_ITEMS"), await simulatorDatabase(), files);
  writePublicData(OUTPUT_FILE, { FOREVER_ITEM_EFFECTS: output });
  console.error("Wrote " + countOfEffects(output) + " counted effects of " + Object.keys(output).length + " items to web/public/data/" + OUTPUT_FILE);
}

if (import.meta.main) {
  await main();
}
