import test from "node:test";
import assert from "node:assert/strict";
import { enchantData, refuseEmptyData } from "../tools/build-enchants.ts";
import type { EnchantFiles } from "../tools/build-enchants.ts";
import { publicData } from "../tools/public-data.ts";
import type { WagoRow } from "../tools/wago.ts";
import type { SimulatorEnchant } from "../tools/wowsims.ts";
import type { Recipe } from "../web/src/crafting-plan.ts";
import type { EnchantData, EnchantEffect, EnchantFit, EnchantItem } from "../web/src/types.ts";

type EnchantPart = [kind: number, target: number, points: number];

const SCHOOL_DAMAGE = "2";
const APPLY_AURA = "6";
const PERMANENT_ENCHANT = "53";
const PROC_SPELL = 1;
const WEAPON_DAMAGE = 2;
const EQUIP_SPELL = 3;
const RESISTANCE = 4;
const STAT = 5;
const AGILITY = 3;
const STAMINA = 7;
const HEALING = 41;
const SPELL_DAMAGE = 42;
const SKINNING = 114;
const EQUIP_SPELL_ID = 900;
const PROC_SPELL_ID = 901;
const WEAPON = 2;
const ARMOR = 4;
const MELEE_WEAPONS = 189939;
const TWO_HANDERS = 1378;
const BOWS_GUNS_CROSSBOWS = 262156;
const ALL_ARMOR = 31;
const CLOTH_TO_PLATE = 30;
const MANA = 0;
const ENERGY = 3;
const BLACKSMITHING = 164;
const LOCKPICKING = 633;
const LESSER_AGILITY = 2618;
const MINOR_HASTE = 931;
const STATS_NO_ITEM_HAS = ["ATTACK_SPEED_PERCENT", "CASTING_SPEED_PERCENT", "MELEE_SPEED_PERCENT", "RANGED_HIT_RATING"];

function enchantment(id: number, name: string, parts: EnchantPart[], itemLevel?: number): WagoRow {
  const row: WagoRow = { ID: String(id), Name_lang: name, ItemLevelMin: String(itemLevel || 0) };
  for (const position of [0, 1, 2]) {
    const [kind, target, points] = parts[position] || [0, 0, 0];
    row["Effect_" + position] = String(kind);
    row["EffectArg_" + position] = String(target);
    row["EffectPointsMin_" + position] = String(points);
  }
  return row;
}

function spellEffect(spellId: number, effect: string, points: number, fields?: WagoRow): WagoRow {
  return Object.assign({ SpellID: String(spellId), EffectIndex: "0", Effect: effect, EffectBasePointsF: String(points), EffectAura: "0", EffectAuraPeriod: "0", EffectMiscValue_0: "0", ImplicitTarget_0: "1", EffectTriggerSpell: "0" }, fields);
}

function aura(auraId: number, points: number, target?: number): WagoRow {
  return spellEffect(EQUIP_SPELL_ID, APPLY_AURA, points, { EffectAura: String(auraId), EffectMiscValue_0: String(target || 0) });
}

function placing(spellId: number, enchantId: number): WagoRow {
  return spellEffect(spellId, PERMANENT_ENCHANT, 0, { EffectMiscValue_0: String(enchantId) });
}

function wornOn(spellId: number, itemClass: number, slotMask: number, subclassMask: number): WagoRow {
  return { SpellID: String(spellId), EquippedItemClass: String(itemClass), EquippedItemInvTypes: String(slotMask), EquippedItemSubclass: String(subclassMask) };
}

function filesOf(fields: Partial<EnchantFiles>): EnchantFiles {
  return Object.assign({
    enchantments: [], spellNames: [], equippedItems: [], targetRestrictions: [], skillAbilities: [], sparseItems: [],
    spellEffects: [], spellMiscs: [], spellDurations: [], itemEffects: [], itemEffectLinks: []
  }, fields);
}

function effectOf(row: WagoRow, spellEffects: WagoRow[], more?: Partial<EnchantFiles>, simulatorEnchants?: SimulatorEnchant[]): EnchantEffect {
  const files = filesOf(Object.assign({ enchantments: [row], spellEffects: spellEffects.concat([placing(1, Number(row.ID))]) }, more));
  return enchantData(files, [], simulatorEnchants || []).effects[row.ID];
}

function equipEffect(auras: WagoRow[], more?: Partial<EnchantFiles>): EnchantEffect {
  return effectOf(enchantment(50, "Equip", [[EQUIP_SPELL, EQUIP_SPELL_ID, 0]]), auras, more);
}

function neededWeapon(subclassMask: number): Partial<EnchantFiles> {
  return { equippedItems: [wornOn(EQUIP_SPELL_ID, WEAPON, 0, subclassMask)] };
}

function textOf(name: string, parts: EnchantPart[], spellEffects: WagoRow[]): string {
  return effectOf(enchantment(50, name, parts), spellEffects, { spellNames: [{ ID: String(EQUIP_SPELL_ID), Name_lang: "Tinker: Teleport" }] }).text;
}

function recipe(id: number, profession: string, itemId: number | null): Recipe {
  return { id: id, profession: profession, itemId: itemId, quantity: 1, reagents: [[10940, 1]] };
}

function fitOf(itemClass: number, slotMask: number, subclassMask: number): EnchantFit[] | undefined {
  const files = filesOf({
    spellEffects: [placing(10, 50)],
    equippedItems: [wornOn(10, itemClass, slotMask, subclassMask)],
    skillAbilities: [{ ID: "7", Spell: "10" }]
  });
  const data = enchantData(files, [recipe(7, "Enchanting", null)], []);
  return data.fits[0];
}

test("an enchant's own numbers become stats, armor and weapon damage, and a skill none", function readsOwnNumbers() {
  assert.deepEqual(effectOf(enchantment(1, "Agility +$k1", [[STAT, AGILITY, 4]]), []), { text: "Agility +4", stats: { AGILITY: 4 } });
  assert.deepEqual(effectOf(enchantment(2, "Stamina +$k2 and Armor +$k1", [[RESISTANCE, 0, 24], [STAT, STAMINA, 3]]), []), { text: "Stamina +3, Armor +24", stats: { STAMINA: 3 }, armor: 24 });
  assert.deepEqual(effectOf(enchantment(3, "Scope (+3 Damage)", [[WEAPON_DAMAGE, 0, 3]]), []), { text: "Scope (+3 Damage)", weaponDamage: 3 });
  assert.deepEqual(effectOf(enchantment(4, "Healing Spells +$k1, Damage Spells +$k2", [[STAT, HEALING, 16], [STAT, SPELL_DAMAGE, 6]]), []), { text: "Healing Spells +16, Damage Spells +6", stats: { SPELL_HEALING_DONE: 16, SPELL_DAMAGE_DONE: 6 } });
  assert.deepEqual(effectOf(enchantment(5, "Skinning +$k1", [[STAT, SKINNING, 10]]), []), { text: "Skinning +10" });
});

test("an equip spell's auras become stats: one or all five, resistances, one school's damage, defense, mana and block value", function readsAuras() {
  assert.deepEqual(equipEffect([aura(29, 3, 1)]).stats, { AGILITY: 3 });
  assert.deepEqual(equipEffect([aura(29, 3, -1)]).stats, { STRENGTH: 3, AGILITY: 3, STAMINA: 3, INTELLECT: 3, SPIRIT: 3 });
  assert.deepEqual(equipEffect([aura(22, 5, 126)]).stats, { FIRE_RESISTANCE: 5, NATURE_RESISTANCE: 5, FROST_RESISTANCE: 5, SHADOW_RESISTANCE: 5, ARCANE_RESISTANCE: 5 });
  assert.equal(equipEffect([aura(674, 100, 1)]).armor, 100);
  assert.deepEqual(equipEffect([aura(13, 20, 32)]).stats, { BONUS_STAT_SHADOW_DAMAGE_DONE: 20 });
  assert.deepEqual(equipEffect([aura(30, 7, 95), aura(85, 4), aura(274, 15)]).stats, { DEFENSE_SKILL_RATING: 7, MANA_REGENERATION: 4, BLOCK_VALUE: 15 });
});

test("the text of an equip spell with one stat says what the spell gives; one with several, a percent or another number of its own keeps its name", function statesSpellAmount() {
  const equip: EnchantPart[] = [[EQUIP_SPELL, EQUIP_SPELL_ID, 0]];
  assert.equal(textOf("Agility +15", equip, [aura(29, 9, 1)]), "Agility +9");
  assert.equal(textOf("+15 Agility", equip, [aura(29, 9, 1)]), "Agility +9");
  assert.equal(textOf("Armor +125", equip, [aura(22, 100, 1)]), "Armor +100");
  assert.equal(textOf("All Stats +1", equip, [aura(29, 3, -1)]), "All Stats +1");
  assert.equal(textOf("Attack Speed +1%", equip, [aura(342, 1)]), "Attack Speed +1%");
  assert.equal(textOf("Beastslaying +2", equip, []), "Beastslaying +2");
  assert.equal(textOf("Agility +$k2", equip.concat([[STAT, AGILITY, 4]]), []), "Agility +4");
  assert.equal(textOf("Swiftness +5", [[STAT, AGILITY, 4]], []), "Swiftness +5");
});

test("equal spell damage and healing are spell power, and equal melee and ranged attack power are attack power", function mergesEqualStats() {
  assert.deepEqual(equipEffect([aura(13, 30, 126), aura(135, 30, 126)]).stats, { SPELL_POWER: 30 });
  assert.deepEqual(equipEffect([aura(135, 55, 126), aura(13, 19, 126)]).stats, { SPELL_HEALING_DONE: 55, SPELL_DAMAGE_DONE: 19 });
  assert.deepEqual(equipEffect([aura(99, 30), aura(124, 30)]).stats, { ATTACK_POWER: 30 });
  assert.deepEqual(equipEffect([aura(124, 24)]).stats, { RANGED_ATTACK_POWER: 24 });
});

test("a percent of hit is 10 rating, once for weapons and spells together; faster attacks and casts stay percents", function ratesPercents() {
  assert.deepEqual(equipEffect([aura(54, 3)]).stats, { HIT_RATING: 30 });
  assert.deepEqual(equipEffect([aura(55, 2)]).stats, { HIT_RATING: 20 });
  assert.deepEqual(equipEffect([aura(54, 1), aura(55, 1)]).stats, { HIT_RATING: 10 });
  assert.deepEqual(equipEffect([aura(342, 1), aura(65, 1)]).stats, { ATTACK_SPEED_PERCENT: 1, CASTING_SPEED_PERCENT: 1 });
  assert.deepEqual(equipEffect([aura(319, 1), aura(140, 1)]).stats, { ATTACK_SPEED_PERCENT: 1 });
  assert.deepEqual(equipEffect([aura(319, 3)]).stats, { MELEE_SPEED_PERCENT: 3 });
});

test("hit from a spell that needs a bow, gun or crossbow is hit for ranged attacks only", function tellsRangedHitApart() {
  assert.deepEqual(equipEffect([aura(54, 3)], neededWeapon(BOWS_GUNS_CROSSBOWS)).stats, { RANGED_HIT_RATING: 30 });
  assert.deepEqual(equipEffect([aura(54, 3)], neededWeapon(BOWS_GUNS_CROSSBOWS + TWO_HANDERS)).stats, { HIT_RATING: 30 });
  assert.deepEqual(equipEffect([aura(54, 3)], neededWeapon(MELEE_WEAPONS)).stats, { HIT_RATING: 30 });
});

test("power regeneration counts only when the power is mana", function readsManaRegeneration() {
  assert.deepEqual(equipEffect([aura(85, 4, MANA)]).stats, { MANA_REGENERATION: 4 });
  assert.deepEqual(equipEffect([aura(85, 4, ENERGY)]), { text: "Equip" });
});

test("crit, dodge, block chance, other skills, creature damage, speed and threat stay text only", function leavesOutTheRest() {
  for (const unvalued of [aura(52, 1), aura(290, 2), aura(49, 1), aura(51, 2), aura(30, 5, 186), aura(59, 6, 1), aura(31, 8), aura(10, -2, 127), aura(42, 0)]) {
    assert.deepEqual(equipEffect([unvalued]), { text: "Equip" }, "aura " + unvalued.EffectAura);
  }
});

test("a text is a list of names with their amounts, with every number filled in", function writesTexts() {
  const spell = [aura(29, 16, 2), Object.assign(aura(30, 7, 95), { EffectIndex: "2" })];
  assert.equal(textOf("+$k1 Spell Power", [[STAT, 45, 12]], []), "Spell Power +12");
  assert.equal(textOf("+10 Shadow Resistance", [], []), "Shadow Resistance +10");
  assert.equal(textOf("+$k1 Intellect and +$k2 Spirit", [[STAT, 5, 6], [STAT, 6, 5]], []), "Intellect +6, Spirit +5");
  assert.equal(textOf("+$k1 Healing Power & +$k2 Spell Damage", [[STAT, HEALING, 66], [STAT, SPELL_DAMAGE, 22]], []), "Healing Power +66, Spell Damage +22");
  assert.equal(textOf("Healing and Spell Damage +18/Spell Hit +1%", [], []), "Healing and Spell Damage +18, Spell Hit +1%");
  assert.equal(textOf("Healing +31 and 5 mana per 5 sec.", [], []), "Healing +31, 5 mana per 5 sec.");
  assert.equal(textOf("MANA/FR +85/14", [], []), "MANA/FR +85/14");
  assert.equal(textOf("Stamina +$900s1 and Defense +$900s3", [[EQUIP_SPELL, EQUIP_SPELL_ID, 0]], spell), "Stamina +16, Defense +7");
  assert.equal(textOf("$@spelldesc900", [[EQUIP_SPELL, EQUIP_SPELL_ID, 0]], []), "Tinker: Teleport");
});

test("a chance on hit counts what its spell does at the simulator's rate, but not against one creature type", function readsProcs() {
  const row = enchantment(803, "Fiery Weapon", [[PROC_SPELL, PROC_SPELL_ID, 0]]);
  const damage = [spellEffect(PROC_SPELL_ID, SCHOOL_DAMAGE, 40)];
  const perMinute = [{ effectId: 803, procRate: { kind: 1, rate: 6 } }];
  assert.deepEqual(effectOf(row, damage, {}, perMinute), { text: "Fiery Weapon", proc: { ppm: 6, damage: 40 } });
  assert.deepEqual(effectOf(row, damage, {}, [{ effectId: 803, procRate: { kind: 2, rate: 15, icdMs: 5000 } }]).proc, { perHit: 0.15, icdSeconds: 5, damage: 40 });
  assert.deepEqual(effectOf(row, damage, {}, [{ effectId: 803 }]), { text: "Fiery Weapon" });
  assert.deepEqual(effectOf(row, damage, { targetRestrictions: [{ SpellID: String(PROC_SPELL_ID), TargetCreatureType: "4" }] }, perMinute), { text: "Fiery Weapon" });
  assert.deepEqual(effectOf(row, damage, { targetRestrictions: [{ SpellID: String(PROC_SPELL_ID), TargetCreatureType: "0" }] }, perMinute).proc, { ppm: 6, damage: 40 });
});

test("a proc on spell casts isn't a chance on hit, so it isn't counted", function leavesOutCastProcs() {
  const row = enchantment(7941, "Grand Arcanist", [[EQUIP_SPELL, EQUIP_SPELL_ID, 0]]);
  const casts = [aura(42, 0), spellEffect(PROC_SPELL_ID, SCHOOL_DAMAGE, 40)];
  assert.deepEqual(effectOf(row, casts, {}, [{ effectId: 7941, procRate: { kind: 2, rate: 7 } }]), { text: "Grand Arcanist" });
});

test("a weapon mask names the one-handers and the two-handers apart", function readsWeaponFits() {
  const twoHanders = { slots: ["TWOHWEAPON"], subclasses: ["Axe", "Mace", "Polearm", "Sword", "Staff"] };
  assert.deepEqual(fitOf(WEAPON, 0, TWO_HANDERS), [twoHanders]);
  assert.deepEqual(fitOf(WEAPON, 0, MELEE_WEAPONS), [{ slots: ["WEAPON", "WEAPONMAINHAND", "WEAPONOFFHAND"], subclasses: ["Axe", "Mace", "Sword", "Fist Weapon", "Miscellaneous", "Dagger"] }, twoHanders]);
  assert.deepEqual(fitOf(WEAPON, 0, BOWS_GUNS_CROSSBOWS), [{ slots: ["RANGED"], subclasses: ["Bow"] }, { slots: ["RANGEDRIGHT"], subclasses: ["Gun", "Crossbow"] }]);
});

test("an armor mask names slots and materials, a chest enchant takes robes, and a shield counts by either mask", function readsArmorFits() {
  assert.deepEqual(fitOf(ARMOR, 1048608, ALL_ARMOR), [{ slots: ["CHEST", "ROBE"], subclasses: ["Miscellaneous", "Cloth", "Leather", "Mail", "Plate"] }]);
  assert.deepEqual(fitOf(ARMOR, 1050016, CLOTH_TO_PLATE), [{ slots: ["CHEST", "LEGS", "FEET", "HAND", "ROBE"], subclasses: ["Cloth", "Leather", "Mail", "Plate"] }]);
  assert.deepEqual(fitOf(ARMOR, 65536, 0), [{ slots: ["CLOAK"] }]);
  assert.deepEqual(fitOf(ARMOR, 16384, 0), [{ slots: ["SHIELD"] }]);
  assert.deepEqual(fitOf(ARMOR, 0, 64), [{ slots: ["SHIELD"] }]);
  assert.equal(fitOf(15, 0, 16), undefined);
});

test("recipes are the enchanting ones, items the kits a recipe makes that can be traded, and equal fits are listed once", function readsRecipesAndItems() {
  const files = filesOf({
    enchantments: [enchantment(247, "Agility +$k1", [[STAT, AGILITY, 3]]), enchantment(8484, "Armor +$k1", [[RESISTANCE, 0, 24]]), enchantment(76, "Unused", [])],
    spellEffects: [placing(10, 247), placing(11, 247), placing(12, 8484), placing(13, 8484)],
    equippedItems: [wornOn(10, ARMOR, 512, ALL_ARMOR), wornOn(11, ARMOR, 256, ALL_ARMOR), wornOn(12, ARMOR, 512, ALL_ARMOR), wornOn(13, ARMOR, 64, 0)],
    skillAbilities: [{ ID: "1", Spell: "10" }, { ID: "2", Spell: "11" }, { ID: "3", Spell: "13" }],
    sparseItems: [sparseItem(4265, { RequiredLevel: "20" }), sparseItem(18251, { Bonding: "1" }), sparseItem(999)],
    itemEffects: [{ ID: "80", SpellID: "12" }],
    itemEffectLinks: [{ ItemID: "4265", ItemEffectID: "80" }, { ItemID: "18251", ItemEffectID: "80" }, { ItemID: "999", ItemEffectID: "80" }]
  });
  const recipes = [recipe(3, "Engineering", null), recipe(1, "Enchanting", null), recipe(2, "Enchanting", null), recipe(5, "Leatherworking", 4265), recipe(6, "Leatherworking", 18251), recipe(7, "Leatherworking", 2997)];
  const data = enchantData(files, recipes, []);
  assert.deepEqual(data.recipes, { 1: [247, 0], 2: [247, 1] });
  assert.deepEqual(data.items, { 4265: { enchant: 8484, fits: 0, requiredLevel: 20 } });
  assert.deepEqual(data.fits.map(function slotsOf(fit) { return fit[0].slots; }), [["WRIST"], ["FEET"]]);
  assert.deepEqual(Object.keys(data.effects), ["247", "8484"]);
});

function sparseItem(id: number, fields?: WagoRow): WagoRow {
  return Object.assign({ ID: String(id), Bonding: "0", RequiredLevel: "0", RequiredSkill: "0", RequiredSkillRank: "0" }, fields);
}

function kitOf(item: WagoRow, itemLevel: number): EnchantItem | undefined {
  const files = filesOf({
    enchantments: [enchantment(34, "Counterweight", [], itemLevel)],
    spellEffects: [placing(10, 34)],
    equippedItems: [wornOn(10, WEAPON, 0, TWO_HANDERS)],
    sparseItems: [item],
    itemEffects: [{ ID: "80", SpellID: "10" }],
    itemEffectLinks: [{ ItemID: item.ID, ItemEffectID: "80" }]
  });
  return enchantData(files, [recipe(5, "Blacksmithing", Number(item.ID))], []).items[item.ID];
}

test("a kit has what the game asks of it: a level, a profession skill and an item level of the gear", function readsKitNeeds() {
  assert.deepEqual(kitOf(sparseItem(6043), 0), { enchant: 34, fits: 0, requiredLevel: 0 });
  assert.deepEqual(kitOf(sparseItem(6043, { RequiredLevel: "20" }), 15), { enchant: 34, fits: 0, requiredLevel: 20, itemLevel: 15 });
  assert.deepEqual(kitOf(sparseItem(6043, { RequiredSkill: String(BLACKSMITHING), RequiredSkillRank: "165" }), 0), { enchant: 34, fits: 0, requiredLevel: 0, skill: ["Blacksmithing", 165] });
});

test("a kit that needs a skill which isn't a profession is left out, since nothing says who has it", function leavesOutUnknownSkills() {
  assert.equal(kitOf(sparseItem(6043, { RequiredSkill: String(LOCKPICKING), RequiredSkillRank: "100" }), 0), undefined);
});

test("nothing is written when no recipe, no kit or no proc rate was read", function refusesEmptyData() {
  const whole: EnchantData = { effects: { 803: { text: "Fiery Weapon", proc: { ppm: 6, damage: 40 } } }, recipes: { 1: [803, 0] }, items: { 4265: { enchant: 803, fits: 0, requiredLevel: 0 } }, fits: [] };
  assert.doesNotThrow(function writes() { refuseEmptyData(whole); });
  for (const missing of [{ recipes: {} }, { items: {} }, { effects: { 803: { text: "Fiery Weapon" } } }]) {
    assert.throws(function refuses() { refuseEmptyData(Object.assign({}, whole, missing)); }, /enchants\.js is not written/, Object.keys(missing).join());
  }
});

function shippedEnchants(): EnchantData {
  return publicData("enchants.js", "FOREVER_ENCHANTS") as EnchantData;
}

test("the shipped enchants cover those seen on worn gear, with every text filled in and only stats the planner knows", function shippedEffectsHold() {
  const effects = shippedEnchants().effects;
  for (const id of [8481, 8484, 8487, 15, 24, 66, 242, 247, 783, 856, 884, 8203, 8204]) {
    assert.ok(effects[id].stats !== undefined || effects[id].armor !== undefined, "enchant " + id);
  }
  assert.equal(JSON.stringify(effects[LESSER_AGILITY]), "{\"text\":\"Agility +9\",\"stats\":{\"AGILITY\":9}}");
  assert.equal(JSON.stringify(effects[MINOR_HASTE].stats), "{\"ATTACK_SPEED_PERCENT\":1,\"CASTING_SPEED_PERCENT\":1}");
  const statKeys = new Set(STATS_NO_ITEM_HAS);
  for (const item of publicData("items.js", "FOREVER_ITEMS")) {
    for (const statKey of Object.keys(item.stats)) {
      statKeys.add(statKey);
    }
  }
  for (const id of Object.keys(effects)) {
    assert.match(effects[id].text, /^[^$]+$/, "enchant " + id);
    for (const statKey of Object.keys(effects[id].stats || {})) {
      assert.ok(statKeys.has(statKey), id + " " + statKey);
    }
  }
});

test("the shipped kits have their needs, and the hit scope counts for ranged attacks only", function shippedKitsHold() {
  const { items, effects } = shippedEnchants();
  assert.equal(items[6043].skill?.join(), "Blacksmithing,165");
  assert.deepEqual([items[4265].requiredLevel, items[4265].itemLevel, items[4265].skill], [20, 15, undefined]);
  assert.deepEqual(Object.entries(effects[items[18283].enchant].stats || {}), [["RANGED_HIT_RATING", 30]]);
});

test("every shipped recipe goes on the gear its name says", function shippedFitsMatchNames() {
  const slotByName: Record<string, string> = { "2H Weapon": "TWOHWEAPON", "Weapon": "WEAPON", "Bracer": "WRIST", "Chest": "CHEST", "Cloak": "CLOAK", "Boots": "FEET", "Gloves": "HAND", "Shield": "SHIELD", "Necklace": "NECK", "Off-Hand": "HOLDABLE" };
  const data = shippedEnchants();
  const names = publicData("recipe-levels.js", "FOREVER_RECIPE_NAMES") || {};
  for (const id of Object.keys(data.recipes)) {
    const gear = /^Enchant (.+?) - /.exec(names[id]);
    assert.ok(gear !== null, names[id]);
    const slots = data.fits[data.recipes[id][1]].flatMap(function slotsOf(fit) { return fit.slots; });
    assert.ok(slots.includes(slotByName[gear[1]]), names[id] + ": " + slots.join(", "));
  }
});
