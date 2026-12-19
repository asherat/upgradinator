import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import "./helpers/globals.ts";

function addonWeaponSpellIds(): number[] {
  const lua = fs.readFileSync(new URL("../addons/Upgradinator/Upgradinator.lua", import.meta.url), "utf8");
  const match = /local WEAPON_SPELL_IDS = \{([^}]*)\}/.exec(lua);
  assert.ok(match, "the addon lists its weapon spells");
  return match[1].split(",").map(function spellId(text) {
    return Number(text.trim());
  }).sort(compareNumbers);
}

function compareNumbers(first: number, second: number): number {
  return first - second;
}

function weaponSkillSpellId(skill: { spellId: number }): number {
  return skill.spellId;
}

test("the addon reads exactly the weapon spells the site names, so a trained type is never marked untrained", function weaponSpellsMatch() {
  assert.deepEqual(addonWeaponSpellIds(), window.GAME_RULES.weaponSkills.map(weaponSkillSpellId).sort(compareNumbers));
});
