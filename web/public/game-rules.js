window.GAME_RULES = {
  equipmentSlots: [
    { key: "HEAD", label: "Head", column: "left", itemSlots: ["HEAD"] },
    { key: "NECK", label: "Neck", column: "left", itemSlots: ["NECK"] },
    { key: "SHOULDER", label: "Shoulders", column: "left", itemSlots: ["SHOULDER"] },
    { key: "BACK", label: "Back", column: "left", itemSlots: ["CLOAK"] },
    { key: "CHEST", label: "Chest", column: "left", itemSlots: ["CHEST", "ROBE"] },
    { key: "SHIRT", label: "Shirt", column: "left", itemSlots: [], cosmetic: true },
    { key: "TABARD", label: "Tabard", column: "left", itemSlots: [], cosmetic: true },
    { key: "WRIST", label: "Wrist", column: "left", itemSlots: ["WRIST"] },
    { key: "HANDS", label: "Hands", column: "right", itemSlots: ["HAND"] },
    { key: "WAIST", label: "Waist", column: "right", itemSlots: ["WAIST"] },
    { key: "LEGS", label: "Legs", column: "right", itemSlots: ["LEGS"] },
    { key: "FEET", label: "Feet", column: "right", itemSlots: ["FEET"] },
    { key: "FINGER_1", label: "Ring", column: "right", itemSlots: ["FINGER"], pairedWith: "FINGER_2", groupLabel: "Rings" },
    { key: "FINGER_2", label: "Ring", column: "right", itemSlots: ["FINGER"], pairedWith: "FINGER_1", groupLabel: "Rings" },
    { key: "TRINKET_1", label: "Trinket", column: "right", itemSlots: ["TRINKET"], pairedWith: "TRINKET_2", groupLabel: "Trinkets" },
    { key: "TRINKET_2", label: "Trinket", column: "right", itemSlots: ["TRINKET"], pairedWith: "TRINKET_1", groupLabel: "Trinkets" },
    { key: "MAIN_HAND", label: "Main hand", column: "bottom", itemSlots: ["WEAPON", "TWOHWEAPON", "WEAPONMAINHAND"] },
    { key: "OFF_HAND", label: "Off hand", column: "bottom", itemSlots: ["SHIELD", "HOLDABLE"] },
    { key: "RANGED", label: "Ranged / relic", column: "bottom", itemSlots: ["RANGED", "RANGEDRIGHT", "THROWN", "RELIC"] }
  ],

  classProficiencies: {
    "Druid": {
      armor: ["Cloth", "Leather", "Miscellaneous", "Idol"],
      oneHand: ["Mace", "Dagger", "Fist Weapon"],
      twoHand: ["Staff", "Mace", "Polearm"],
      ranged: []
    },
    "Warrior": {
      armor: ["Cloth", "Leather", "Mail", "Plate", "Shield", "Miscellaneous"],
      armorFromLevel: { Plate: 40 },
      oneHand: ["Axe", "Sword", "Mace", "Dagger", "Fist Weapon"],
      twoHand: ["Axe", "Sword", "Mace", "Polearm", "Staff"],
      ranged: ["Bow", "Gun", "Crossbow", "Thrown"],
      dualWieldFromLevel: 20
    },
    "Paladin": {
      armor: ["Cloth", "Leather", "Mail", "Plate", "Shield", "Libram", "Miscellaneous"],
      armorFromLevel: { Plate: 40 },
      oneHand: ["Axe", "Sword", "Mace"],
      twoHand: ["Axe", "Sword", "Mace", "Polearm"],
      ranged: []
    },
    "Hunter": {
      armor: ["Cloth", "Leather", "Mail", "Miscellaneous"],
      armorFromLevel: { Mail: 40 },
      oneHand: ["Axe", "Sword", "Dagger", "Fist Weapon"],
      twoHand: ["Axe", "Sword", "Polearm", "Staff"],
      ranged: ["Bow", "Gun", "Crossbow"],
      dualWieldFromLevel: 20
    },
    "Rogue": {
      armor: ["Cloth", "Leather", "Miscellaneous"],
      oneHand: ["Dagger", "Axe", "Sword", "Mace", "Fist Weapon"],
      twoHand: [],
      ranged: ["Bow", "Gun", "Crossbow", "Thrown"],
      dualWieldFromLevel: 10
    },
    "Priest": {
      armor: ["Cloth", "Miscellaneous"],
      oneHand: ["Mace", "Dagger"],
      twoHand: ["Staff"],
      ranged: ["Wand"]
    },
    "Shaman": {
      armor: ["Cloth", "Leather", "Mail", "Shield", "Totem", "Miscellaneous"],
      armorFromLevel: { Mail: 40 },
      oneHand: ["Axe", "Mace", "Dagger", "Fist Weapon"],
      twoHand: ["Axe", "Mace", "Staff"],
      ranged: []
    },
    "Mage": {
      armor: ["Cloth", "Miscellaneous"],
      oneHand: ["Sword", "Dagger"],
      twoHand: ["Staff"],
      ranged: ["Wand"]
    },
    "Warlock": {
      armor: ["Cloth", "Miscellaneous"],
      oneHand: ["Sword", "Dagger"],
      twoHand: ["Staff"],
      ranged: ["Wand"]
    }
  },

  classSpecs: {
    "Druid": ["druid-feral-cat", "druid-feral-bear", "druid-restoration", "druid-balance"],
    "Warrior": ["warrior-arms", "warrior-fury", "warrior-protection"],
    "Paladin": ["paladin-retribution", "paladin-protection", "paladin-holy"],
    "Hunter": ["hunter-beast-mastery", "hunter-marksmanship", "hunter-survival"],
    "Rogue": ["rogue-combat", "rogue-assassination", "rogue-subtlety"],
    "Priest": ["priest-shadow", "priest-holy", "priest-discipline"],
    "Shaman": ["shaman-enhancement", "shaman-elemental", "shaman-restoration"],
    "Mage": ["mage-frost", "mage-fire", "mage-arcane"],
    "Warlock": ["warlock-affliction", "warlock-demonology", "warlock-destruction"]
  },

  talentTreeOrder: {
    Druid: ["Balance", "Feral Combat", "Restoration"],
    Hunter: ["Beast Mastery", "Marksmanship", "Survival"],
    Mage: ["Arcane", "Fire", "Frost"],
    Paladin: ["Holy", "Protection", "Retribution"],
    Priest: ["Discipline", "Holy", "Shadow"],
    Rogue: ["Assassination", "Combat", "Subtlety"],
    Shaman: ["Elemental", "Enhancement", "Restoration"],
    Warlock: ["Affliction", "Demonology", "Destruction"],
    Warrior: ["Arms", "Fury", "Protection"]
  },

  normalRuleset: "Normal",

  specs: {
    "druid-feral-cat": { icon: "ability_druid_catform", label: "Feral (cat)", preset: "feral-cat", talentTree: "Feral Combat", bestArmorOnly: true },
    "druid-feral-bear": { icon: "ability_racial_bearform", label: "Feral (bear)", preset: "feral-bear", bestArmorOnly: true },
    "druid-restoration": { icon: "spell_nature_healingtouch", label: "Restoration", preset: "healer", talentTree: "Restoration" },
    "druid-balance": { icon: "spell_nature_starfall", label: "Balance", preset: "druid-balance", talentTree: "Balance" },
    "warrior-arms": { icon: "ability_warrior_savageblow", label: "Arms", preset: "warrior-arms", talentTree: "Arms", bestArmorOnly: true },
    "warrior-fury": { icon: "ability_warrior_innerrage", label: "Fury", preset: "warrior-fury", talentTree: "Fury", bestArmorOnly: true },
    "warrior-protection": { icon: "ability_warrior_defensivestance", label: "Protection", preset: "plate-tank", talentTree: "Protection", bestArmorOnly: true },
    "paladin-retribution": { icon: "spell_holy_auraoflight", label: "Retribution", preset: "paladin-retribution", talentTree: "Retribution", bestArmorOnly: true, talents: [{ name: "Champion of the Light", stat: "INTELLECT", weight: 1.06 }] },
    "paladin-protection": { icon: "spell_holy_devotionaura", label: "Protection", preset: "plate-tank", talentTree: "Protection", bestArmorOnly: true },
    "paladin-holy": { icon: "spell_holy_holybolt", label: "Holy", preset: "healer", talentTree: "Holy" },
    "hunter-beast-mastery": { icon: "ability_hunter_beasttaming", label: "Beast Mastery", preset: "hunter-beast-mastery", talentTree: "Beast Mastery", bestArmorOnly: true, talents: [{ name: "Careful Aim", stat: "INTELLECT", weight: 1.14 }] },
    "hunter-marksmanship": { icon: "ability_marksmanship", label: "Marksmanship", preset: "hunter-marksmanship", talentTree: "Marksmanship", bestArmorOnly: true, talents: [{ name: "Careful Aim", stat: "INTELLECT", weight: 1.13 }] },
    "hunter-survival": { icon: "ability_hunter_swiftstrike", label: "Survival", preset: "hunter-survival", talentTree: "Survival", bestArmorOnly: true, talents: [{ name: "Careful Aim", stat: "INTELLECT", weight: 1.6 }] },
    "rogue-combat": { icon: "ability_backstab", label: "Combat", preset: "rogue-combat", talentTree: "Combat", bestArmorOnly: true },
    "rogue-assassination": { icon: "ability_rogue_eviscerate", label: "Assassination", preset: "rogue-assassination", talentTree: "Assassination", bestArmorOnly: true, daggersFromLevel: 40 },
    "rogue-subtlety": { icon: "ability_stealth", label: "Subtlety", preset: "rogue-subtlety", talentTree: "Subtlety", bestArmorOnly: true },
    "priest-shadow": { icon: "spell_shadow_shadowwordpain", label: "Shadow", preset: "priest-shadow", talentTree: "Shadow" },
    "priest-holy": { icon: "spell_holy_renew", label: "Holy", preset: "healer", talentTree: "Holy", talents: [{ name: "Spiritual Guidance", stat: "SPIRIT", weight: 0.25 }] },
    "priest-discipline": { icon: "spell_holy_wordfortitude", label: "Discipline", preset: "priest-discipline", talentTree: "Discipline" },
    "shaman-enhancement": { icon: "spell_nature_lightningshield", label: "Enhancement", preset: "shaman-enhancement", talentTree: "Enhancement", bestArmorOnly: true, talents: [{ name: "Mental Dexterity", stat: "INTELLECT", weight: 1.3 }, { name: "Mental Quickness", stat: "INTELLECT", weight: 0.55 }] },
    "shaman-elemental": { icon: "spell_nature_lightning", label: "Elemental", preset: "shaman-elemental", talentTree: "Elemental" },
    "shaman-restoration": { icon: "spell_nature_magicimmunity", label: "Restoration", preset: "healer", talentTree: "Restoration" },
    "mage-frost": { icon: "spell_frost_frostbolt02", label: "Frost", preset: "mage-frost", talentTree: "Frost" },
    "mage-fire": { icon: "spell_fire_firebolt02", label: "Fire", preset: "mage-fire", talentTree: "Fire" },
    "mage-arcane": { icon: "spell_holy_magicalsentry", label: "Arcane", preset: "mage-arcane", talentTree: "Arcane", talents: [{ name: "Arcane Blast", stat: "INTELLECT", weight: 0.55 }] },
    "warlock-affliction": { icon: "spell_shadow_deathcoil", label: "Affliction", preset: "warlock-affliction", talentTree: "Affliction" },
    "warlock-demonology": { icon: "spell_shadow_metamorphosis", label: "Demonology", preset: "warlock-demonology", talentTree: "Demonology" },
    "warlock-destruction": { icon: "spell_shadow_rainoffire", label: "Destruction", preset: "warlock-destruction", talentTree: "Destruction" }
  },

  feralSpecs: { cat: "druid-feral-cat", bear: "druid-feral-bear" },

  playstyles: {
    "questing": { label: "Questing", multipliers: { EXPERTISE_RATING: 0.5 }, hitCaps: { melee: 5, spells: 4 }, pvpRulesetLabel: "Questing (PvP realm)", pvpRulesetStaminaShare: 0.6, wandDamageWeight: 1, wandDamageLastLevel: 20 },
    "dungeons": { label: "Dungeons", multipliers: {}, hitCaps: { melee: 8, spells: 17 }, levelsInDungeons: true }
  },

  pvpRuleset: "PvP",
  rpRuleset: "RP",
  rpPvpRuleset: "RP-PvP",
  hardcoreRuleset: "Hardcore",
  hardcorePvpRuleset: "Hardcore PvP",

  defaultPlaystyle: "questing",

  talentPlaces: {
    "Careful Aim": { tree: "Marksmanship", afterPoints: 5, ranks: 5 },
    "Mental Dexterity": { tree: "Enhancement", afterPoints: 5, ranks: 3 },
    "Mental Quickness": { tree: "Enhancement", afterPoints: 20, ranks: 2 },
    "Champion of the Light": { tree: "Retribution", afterPoints: 25, ranks: 5 },
    "Arcane Blast": { tree: "Arcane", afterPoints: 10, ranks: 1 },
    "Spiritual Guidance": { tree: "Holy", afterPoints: 20, ranks: 5 }
  },

  specPresets: {
    "feral-cat": { unit: "attack power", speed: "melee", weights: { STRENGTH: 2.44, AGILITY: 2.77, ATTACK_POWER: 1.0, FERAL_ATTACK_POWER: 1.0, HIT_RATING: 2.35, CRIT_RATING: 2.17, HASTE_RATING: 0.85, EXPERTISE_RATING: 2.25, INTELLECT: 0.21, SPIRIT: 0.09, MANA_REGENERATION: 0.29, BONUS_STAT_PHYSICAL_DAMAGE_DONE: 7.69, MAIN_HAND_DPS: 8.86 } },
    "feral-bear": { unit: "stamina", speed: "melee", weights: { STRENGTH: 0.41, AGILITY: 0.4, STAMINA: 1.0, ATTACK_POWER: 0.19, FERAL_ATTACK_POWER: 0.19, HIT_RATING: 0.66, CRIT_RATING: 0.31, HASTE_RATING: 0.13, EXPERTISE_RATING: 1.94, DEFENSE_SKILL_RATING: 1.68, DODGE_RATING: 0.2, ARMOR: 0.18, EXTRA_ARMOR: 0.18, HEALTH_REGEN: 0.05, BONUS_STAT_PHYSICAL_DAMAGE_DONE: 0.94, MAIN_HAND_DPS: 2.63 } },
    "warrior-arms": { unit: "attack power", speed: "melee", weights: { STRENGTH: 2.2, AGILITY: 1.76, ATTACK_POWER: 1.0, HIT_RATING: 5.03, HASTE_RATING: 1.29, CRIT_RATING: 2.32, EXPERTISE_RATING: 1.57, MAIN_HAND_DPS: 16.71 } },
    "warrior-fury": { unit: "attack power", speed: "melee", weights: { STRENGTH: 2.2, AGILITY: 1.7, ATTACK_POWER: 1.0, HIT_RATING: 1.69, HASTE_RATING: 1.76, CRIT_RATING: 2.26, EXPERTISE_RATING: 2.35, MAIN_HAND_DPS: 12.59, OFF_HAND_DPS: 2.66 } },
    "plate-tank": { unit: "stamina", speed: "melee", weights: { STAMINA: 1.0, STRENGTH: 0.54, AGILITY: 0.49, ATTACK_POWER: 0.23, HIT_RATING: 0.03, CRIT_RATING: 0.38, HASTE_RATING: 0.23, EXPERTISE_RATING: 1.88, DEFENSE_SKILL_RATING: 0.28, BLOCK_VALUE: 0.64, DODGE_RATING: 0.08, PARRY_RATING: 0.1, ARMOR: 0.06, EXTRA_ARMOR: 0.06, HEALTH_REGEN: 0.06, MAIN_HAND_DPS: 1.21 } },
    "paladin-retribution": { unit: "attack power", speed: "melee", weights: { STRENGTH: 2.4, AGILITY: 1.79, INTELLECT: 0.05, SPELL_POWER: 1.46, SPELL_DAMAGE_DONE: 1.46, BONUS_STAT_HOLY_DAMAGE_DONE: 1.46, SPELL_PENETRATION: 0.17, ATTACK_POWER: 1.0, HIT_RATING: 6.73, CRIT_RATING: 2.46, HASTE_RATING: 2.07, EXPERTISE_RATING: 5.34, MANA_REGENERATION: 0.03, MAIN_HAND_DPS: 14.25 } },
    "rogue-combat": { unit: "attack power", speed: "melee", weights: { STAMINA: 0.01, AGILITY: 1.96, STRENGTH: 1.1, CRIT_RATING: 1.7, HASTE_RATING: 1.72, HIT_RATING: 2.42, EXPERTISE_RATING: 2.55, SPELL_PENETRATION: 0.19, ATTACK_POWER: 1.0, BONUS_STAT_PHYSICAL_DAMAGE_DONE: 7.97, MAIN_HAND_DPS: 10.57, OFF_HAND_DPS: 2.93 } },
    "rogue-assassination": { unit: "attack power", speed: "melee", weights: { STAMINA: 0.01, AGILITY: 2.06, STRENGTH: 1.1, CRIT_RATING: 2.02, HASTE_RATING: 1.93, HIT_RATING: 2.8, EXPERTISE_RATING: 2.77, SPELL_PENETRATION: 0.65, ATTACK_POWER: 1.0, BONUS_STAT_PHYSICAL_DAMAGE_DONE: 10.55, MAIN_HAND_DPS: 8.44, OFF_HAND_DPS: 4.16 } },
    "rogue-subtlety": { unit: "attack power", speed: "melee", weights: { STAMINA: 0.01, AGILITY: 1.93, STRENGTH: 1.1, CRIT_RATING: 1.63, HASTE_RATING: 1.43, HIT_RATING: 2.12, EXPERTISE_RATING: 2.42, SPELL_PENETRATION: 0.16, ATTACK_POWER: 1.0, BONUS_STAT_PHYSICAL_DAMAGE_DONE: 6.83, MAIN_HAND_DPS: 10.47, OFF_HAND_DPS: 2.27 } },
    "hunter-beast-mastery": { unit: "attack power", speed: "ranged", weights: { AGILITY: 3.02, INTELLECT: 0.11, RANGED_ATTACK_POWER: 1.0, HIT_RATING: 3.99, CRIT_RATING: 2.76, HASTE_RATING: 2.66, MANA_REGENERATION: 0.18, SPIRIT: 0.06, RANGED_DPS: 9.68 } },
    "hunter-marksmanship": { unit: "attack power", speed: "ranged", weights: { AGILITY: 2.94, INTELLECT: 0.43, RANGED_ATTACK_POWER: 1.0, HIT_RATING: 3.88, CRIT_RATING: 2.56, HASTE_RATING: 2.09, MANA_REGENERATION: 0.68, SPIRIT: 0.22, RANGED_DPS: 9.68 } },
    "hunter-survival": { unit: "attack power", speed: "melee", weights: { AGILITY: 2.94, STRENGTH: 1.12, INTELLECT: 0.15, ATTACK_POWER: 1.0, RANGED_ATTACK_POWER: 0.41, HIT_RATING: 6.82, CRIT_RATING: 3.32, HASTE_RATING: 2.44, MANA_REGENERATION: 0.34, EXPERTISE_RATING: 5.41, MAIN_HAND_DPS: 13.24, OFF_HAND_DPS: 3.18, RANGED_DPS: 0.68 } },
    "shaman-enhancement": { unit: "attack power", speed: "melee", weights: { STRENGTH: 2.2, AGILITY: 1.54, INTELLECT: 0.36, ATTACK_POWER: 1.0, HIT_RATING: 7.7, CRIT_RATING: 2.91, HASTE_RATING: 2.52, EXPERTISE_RATING: 5.02, SPELL_POWER: 1.38, SPELL_DAMAGE_DONE: 1.38, BONUS_STAT_FIRE_DAMAGE_DONE: 0.69, BONUS_STAT_NATURE_DAMAGE_DONE: 0.69, SPELL_PENETRATION: 3.09, SPIRIT: 0.28, MAIN_HAND_DPS: 14.44 } },
    "shaman-elemental": { unit: "spell power", speed: "spells", weights: { INTELLECT: 0.19, SPIRIT: 0.02, SPELL_POWER: 1.0, SPELL_DAMAGE_DONE: 1.0, BONUS_STAT_FIRE_DAMAGE_DONE: 0.31, BONUS_STAT_NATURE_DAMAGE_DONE: 0.69, SPELL_PENETRATION: 1.81, HIT_RATING: 1.18, CRIT_RATING: 0.61, HASTE_RATING: 1.23, MANA_REGENERATION: 0.04 } },
    "priest-shadow": { unit: "spell power", speed: "spells", weights: { INTELLECT: 0.26, SPELL_POWER: 1.0, SPELL_DAMAGE_DONE: 1.0, BONUS_STAT_SHADOW_DAMAGE_DONE: 1.0, SPELL_PENETRATION: 2.49, HIT_RATING: 1.2, CRIT_RATING: 0.99, MANA_REGENERATION: 0.01 } },
    "healer": { unit: "healing", speed: "spells", weights: { SPELL_HEALING_DONE: 1.0, SPELL_POWER: 1.0, CRIT_RATING: 0.3, HASTE_RATING: 0.5, INTELLECT: 0.35, SPIRIT: 0.05, MANA_REGENERATION: 0.6 } },
    "priest-discipline": { unit: "healing", speed: "spells", weights: { SPELL_HEALING_DONE: 1.0, SPELL_POWER: 1.0, CRIT_RATING: 0.7, HASTE_RATING: 0.15, INTELLECT: 0.2, SPIRIT: 0.15, MANA_REGENERATION: 0.4 } },
    "druid-balance": { unit: "spell power", speed: "spells", weights: { INTELLECT: 0.23, SPIRIT: 0.02, SPELL_POWER: 1.0, SPELL_DAMAGE_DONE: 1.0, BONUS_STAT_ARCANE_DAMAGE_DONE: 0.62, BONUS_STAT_NATURE_DAMAGE_DONE: 0.38, HIT_RATING: 1.15, CRIT_RATING: 0.72, HASTE_RATING: 1.0, MANA_REGENERATION: 0.08 } },
    "mage-frost": { unit: "spell power", speed: "spells", weights: { INTELLECT: 0.19, SPIRIT: 0.02, SPELL_POWER: 1.0, SPELL_DAMAGE_DONE: 1.0, BONUS_STAT_FROST_DAMAGE_DONE: 1.0, SPELL_PENETRATION: 2.16, HIT_RATING: 1.49, CRIT_RATING: 0.67, HASTE_RATING: 1.92, MANA_REGENERATION: 0.03 } },
    "mage-fire": { unit: "spell power", speed: "spells", weights: { INTELLECT: 0.4, SPIRIT: 0.07, SPELL_POWER: 1.0, SPELL_DAMAGE_DONE: 1.0, BONUS_STAT_ARCANE_DAMAGE_DONE: 0.12, BONUS_STAT_FIRE_DAMAGE_DONE: 0.88, SPELL_PENETRATION: 2.31, HIT_RATING: 1.56, CRIT_RATING: 0.87, HASTE_RATING: 0.96, MANA_REGENERATION: 0.12 } },
    "mage-arcane": { unit: "spell power", speed: "spells", weights: { INTELLECT: 0.45, SPIRIT: 0.25, SPELL_POWER: 1.0, SPELL_DAMAGE_DONE: 1.0, BONUS_STAT_ARCANE_DAMAGE_DONE: 0.89, BONUS_STAT_FIRE_DAMAGE_DONE: 0.11, SPELL_PENETRATION: 3.18, HIT_RATING: 1.52, CRIT_RATING: 0.7, HASTE_RATING: 1.25, MANA_REGENERATION: 0.3 } },
    "warlock-affliction": { unit: "spell power", speed: "spells", weights: { INTELLECT: 0.34, SPIRIT: 0.03, SPELL_POWER: 1.0, SPELL_DAMAGE_DONE: 1.0, BONUS_STAT_SHADOW_DAMAGE_DONE: 1.0, SPELL_PENETRATION: 0.32, HIT_RATING: 0.73, CRIT_RATING: 0.76, HASTE_RATING: 0.46, MANA_REGENERATION: 0.32 } },
    "warlock-demonology": { unit: "spell power", speed: "spells", weights: { INTELLECT: 0.36, SPIRIT: 0.13, SPELL_POWER: 1.0, SPELL_DAMAGE_DONE: 1.0, BONUS_STAT_SHADOW_DAMAGE_DONE: 0.91, BONUS_STAT_FIRE_DAMAGE_DONE: 0.09, SPELL_PENETRATION: 1.41, HIT_RATING: 1.35, CRIT_RATING: 0.73, HASTE_RATING: 0.99, MANA_REGENERATION: 0.33 } },
    "warlock-destruction": { unit: "spell power", speed: "spells", weights: { INTELLECT: 0.35, SPIRIT: 0.1, SPELL_POWER: 1.0, SPELL_DAMAGE_DONE: 1.0, BONUS_STAT_FIRE_DAMAGE_DONE: 0.65, BONUS_STAT_SHADOW_DAMAGE_DONE: 0.35, SPELL_PENETRATION: 2.68, HIT_RATING: 1.09, CRIT_RATING: 0.73, HASTE_RATING: 0.81, MANA_REGENERATION: 0.32 } }
  },

  statLabels: {
    STRENGTH: "Strength", AGILITY: "Agility", STAMINA: "Stamina", INTELLECT: "Intellect", SPIRIT: "Spirit",
    ATTACK_POWER: "Attack power", FERAL_ATTACK_POWER: "Feral attack power", CRIT_RATING: "Crit",
    HIT_RATING: "Hit", RANGED_HIT_RATING: "Ranged hit", SPELL_POWER: "Spell power", SPELL_DAMAGE_DONE: "Spell damage",
    SPELL_HEALING_DONE: "Healing", MANA_REGENERATION: "Mana per 5 sec", EXTRA_ARMOR: "Bonus armor",
    DODGE_RATING: "Dodge", PARRY_RATING: "Parry", DEFENSE_SKILL_RATING: "Defense", BLOCK_RATING: "Block",
    ATTACK_SPEED_PERCENT: "Attack speed", MELEE_SPEED_PERCENT: "Melee attack speed", RANGED_SPEED_PERCENT: "Ranged attack speed", CASTING_SPEED_PERCENT: "Casting speed",
    BLOCK_VALUE: "Block value", HASTE_RATING: "Haste", EXPERTISE_RATING: "Expertise", HEALTH_REGEN: "Health per 5 sec",
    SPELL_PENETRATION: "Spell penetration", FIRE_RESISTANCE: "Fire resistance", FROST_RESISTANCE: "Frost resistance",
    NATURE_RESISTANCE: "Nature resistance", SHADOW_RESISTANCE: "Shadow resistance", ARCANE_RESISTANCE: "Arcane resistance"
  },

  unknownIconId: 134400,

  weaponSkills: [
    { spellId: 196, name: "One-Handed Axes", hands: "oneHand", subclass: "Axe" },
    { spellId: 197, name: "Two-Handed Axes", hands: "twoHand", subclass: "Axe" },
    { spellId: 198, name: "One-Handed Maces", hands: "oneHand", subclass: "Mace" },
    { spellId: 199, name: "Two-Handed Maces", hands: "twoHand", subclass: "Mace" },
    { spellId: 200, name: "Polearms", hands: "twoHand", subclass: "Polearm" },
    { spellId: 201, name: "One-Handed Swords", hands: "oneHand", subclass: "Sword" },
    { spellId: 202, name: "Two-Handed Swords", hands: "twoHand", subclass: "Sword" },
    { spellId: 227, name: "Staves", hands: "twoHand", subclass: "Staff" },
    { spellId: 1180, name: "Daggers", hands: "oneHand", subclass: "Dagger" },
    { spellId: 15590, name: "Fist Weapons", hands: "oneHand", subclass: "Fist Weapon" },
    { spellId: 264, name: "Bows", hands: "ranged", subclass: "Bow" },
    { spellId: 266, name: "Guns", hands: "ranged", subclass: "Gun" },
    { spellId: 5011, name: "Crossbows", hands: "ranged", subclass: "Crossbow" },
    { spellId: 2567, name: "Thrown", hands: "ranged", subclass: "Thrown" },
    { spellId: 5009, name: "Wands", hands: "ranged", subclass: "Wand" }
  ],

  favorVendorIds: [248196, 248197, 248198, 248199, 248200, 248201, 248202, 256729, 256730, 256731, 256732, 256733, 256734, 256735],
  favorFactionIds: { HORDE: 2587, ALLIANCE: 2586 },

  rankQuests: {
    "Cooking": { "Artisan": { name: "Clamlette Surprise", skill: 225, giverIds: [8125] } },
    "First Aid": { "Artisan": { name: "Triage", skill: 225, giverIds: [12920, 12939] } }
  },

  replacedQuestIds: [
    8905, 8906, 8907, 8908, 8909, 8910, 8911, 8912, 8913, 8914, 8915, 8916, 8917, 8918, 8919, 8920,
    8926, 8927, 8931, 8932, 8933, 8934, 8935, 8936, 8937, 8938, 8939, 8940, 8941, 8942, 8943, 8944,
    8951, 8952, 8953, 8954, 8955, 8956, 8957, 8958, 8959, 8999, 9000, 9001, 9002, 9003, 9004, 9005,
    9006, 9007, 9008, 9009, 9010, 9011, 9012, 9013, 9014, 9016, 9017, 9018, 9019, 9020, 9021, 9022
  ],

  capitals: { HORDE: ["Orgrimmar", "Undercity", "Thunder Bluff"], ALLIANCE: ["Stormwind City", "Ironforge", "Darnassus"] }
};
