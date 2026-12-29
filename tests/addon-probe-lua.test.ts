import test from "node:test";
import assert from "node:assert/strict";
import { wowClient } from "./helpers/wow.ts";
import type { WowClient } from "./helpers/wow.ts";

const PROBE = "addons/UpgradinatorProbe/UpgradinatorProbe.lua";
const SAVED = "UpgradinatorProbeDB.characters[\"Testa Hero\"]";

async function loggedInProbe(setup: string): Promise<WowClient> {
  const wow = await wowClient();
  await wow.run(setup);
  await wow.load(PROBE);
  await wow.run("fireEvent(\"PLAYER_LOGIN\"); fireEvent(\"PLAYER_ENTERING_WORLD\"); advanceTime(20)");
  return wow;
}

test("the probe collects at login without errors and records missing calls as missing", async function probeCollectsAtLogin() {
  const wow = await loggedInProbe("");
  assert.equal(await wow.run("return UpgradinatorProbeDB.probeVersion"), "0.10.0");
  assert.equal(await wow.run("return " + SAVED + ".race.unitRace[1]"), "Tauren");
  assert.equal(await wow.run("return " + SAVED + ".merchantsFavor"), "missing");
  assert.equal(await wow.run("return " + SAVED + ".gameRules.rules.PvPRuleset.value"), 1);
  assert.equal(await wow.run("return " + SAVED + ".weaponSkills.spells.Staves.known.isPlayerSpell"), "missing");
  assert.equal(await wow.run("return " + SAVED + ".weaponSkills.globals.GetNumSkillLines"), "nil");
  assert.ok(wow.printed().some(function mentionsWhatToOpen(line) {
    return line.includes("a trainer and a camp vendor");
  }));
  wow.close();
});

test("the probe keeps a profession's recipe sample across a reload and checks it at the next login", async function probeKeepsRecipeSample() {
  const wow = await loggedInProbe("player.openProfession = { professionName = \"Tailoring\" }; player.recipes = { { recipeID = 2963, learned = true, skillLineAbilityID = 2 }, { recipeID = 3914, learned = false, skillLineAbilityID = 5 } }; function IsPlayerSpell(spellId) return spellId == 2963 end");
  await wow.run("fireEvent(\"TRADE_SKILL_LIST_UPDATE\")");
  assert.equal(await wow.run("return UpgradinatorProbeDB.recipeSamples[\"Testa Hero\"].Tailoring.unlearned[1].recipeId"), 3914);
  await wow.run("fireEvent(\"PLAYER_LOGIN\")");
  assert.equal(await wow.run("return " + SAVED + ".recipesAtLogin.stored.Tailoring[1].known.isPlayerSpell[2]"), true);
  assert.equal(await wow.run("return " + SAVED + ".recipesAtLogin.stored.Tailoring[2].known.isPlayerSpell[2]"), false);
  wow.close();
});

test("the probe reads every trainer service with all filters on and puts the filters back", async function probeReadsTrainer() {
  const wow = await loggedInProbe([
    "trainerFilter = { available = 1, unavailable = 0, used = 0 }",
    "function GetTrainerServiceTypeFilter(name) return trainerFilter[name] end",
    "function SetTrainerServiceTypeFilter(name, value) trainerFilter[name] = value; fireEvent(\"TRAINER_UPDATE\") end",
    "function GetNumTrainerServices() if trainerFilter.unavailable == 1 then return 2 end return 1 end",
    "function GetTrainerServiceInfo(index) return \"Service \" .. index, \"\", \"available\" end",
    "function GetTrainerServiceLevelReq(index) return 10 * index end"
  ].join("\n"));
  await wow.run("fireEvent(\"TRAINER_SHOW\")");
  assert.equal(await wow.run("return " + SAVED + ".trainers[1].services.count"), 2);
  assert.equal(await wow.run("return " + SAVED + ".trainers[1].services.services[2].levelReq[2]"), 20);
  assert.equal(await wow.run("return trainerFilter.unavailable"), 0);
  assert.equal(await wow.run("return trainerFilter.available"), 1);
  wow.close();
});

test("the probe keeps window readings and recipe samples across a reload", async function probeKeepsWindowReadings() {
  const wow = await loggedInProbe("function GetNumTrainerServices() return 1 end; function GetTrainerServiceInfo(index) return \"Service\", \"\", \"available\" end");
  await wow.run("fireEvent(\"TRAINER_SHOW\"); UpgradinatorProbeDB.recipeSamples[\"Testa Hero\"] = { Tailoring = { learned = {}, unlearned = {} } }");
  await wow.load(PROBE);
  await wow.run("fireEvent(\"PLAYER_LOGIN\")");
  assert.equal(await wow.run("return " + SAVED + ".trainers[1].services.count"), 1);
  assert.equal(await wow.run("return type(UpgradinatorProbeDB.recipeSamples[\"Testa Hero\"].Tailoring)"), "table");
  wow.close();
});

test("the probe keeps the worn links at each gear event of the player, and how many quests and factions are listed when a header is folded", async function probeReadsGearEventsAndLists() {
  const wow = await loggedInProbe("player.links[5] = \"plain\"; player.questLog = { { questID = 0, isHeader = true, isCollapsed = false }, { questID = 624 } }");
  await wow.run("player.links[5] = \"enchanted\"; fireEvent(\"UNIT_INVENTORY_CHANGED\", \"target\"); fireEvent(\"UNIT_INVENTORY_CHANGED\", \"player\")");
  assert.equal(await wow.run("return #" + SAVED + ".gearEvents"), 1);
  assert.equal(await wow.run("return " + SAVED + ".gearEvents[1].links[5]"), "enchanted");
  await wow.run("player.questLog = { { questID = 0, isHeader = true, isCollapsed = true } }; advanceTime(4)");
  assert.deepEqual(await wow.run("local reads = " + SAVED + ".listReads; return #reads .. \" \" .. reads[1].quests.entries .. reads[1].quests.folded .. \" \" .. reads[2].quests.entries .. reads[2].quests.folded"), "2 10 01");
  wow.close();
});

test("the probe reads hit again after a talent group switch and keeps only gear from the bags", async function probeReadsTalentsAndBags() {
  const wow = await loggedInProbe([
    "player.containers = { [0] = { { itemID = 10, hyperlink = \"|Hitem:10|h\", isBound = true, quality = 2 }, { itemID = 11, hyperlink = \"|Hitem:11|h\", isBound = false, quality = 1 } } }",
    "function C_Container.GetContainerNumSlots(bag) if bag == 0 then return 2 end return 0 end",
    "function C_Item.GetItemInfoInstant(itemId) if itemId == 10 then return itemId, \"Armor\", \"Cloth\", \"INVTYPE_CHEST\" end return itemId, \"Trade Goods\", \"Cloth\", \"\" end"
  ].join("\n"));
  assert.equal(await wow.run("return #" + SAVED + ".bagGear.gear"), 1);
  assert.equal(await wow.run("return " + SAVED + ".bagGear.gear[1].isBound"), true);
  await wow.run("fireEvent(\"ACTIVE_TALENT_GROUP_CHANGED\"); advanceTime(6)");
  assert.equal(await wow.run("return " + SAVED + ".talentEvents[1].event"), "ACTIVE_TALENT_GROUP_CHANGED");
  assert.equal(await wow.run("return " + SAVED + ".talentEventsLater[1].event"), "ACTIVE_TALENT_GROUP_CHANGED");
  wow.close();
});
