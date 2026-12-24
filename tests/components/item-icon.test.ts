import { beforeEach, expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import ItemIcon from "../../web/src/components/ItemIcon.vue";
import type { GameRules, Item } from "../../web/src/types.ts";

const ICONS = "https://render.worldofwarcraft.com/forever-eu/icons/56/";

function gameRules(): GameRules {
  return {
    equipmentSlots: [], classProficiencies: {}, classSpecs: {}, specs: {},
    feralSpecs: { cat: "", bear: "" }, talentTreeOrder: {}, playstyles: {},
    defaultPlaystyle: "", pvpRuleset: "", rpRuleset: "", rpPvpRuleset: "", hardcoreRuleset: "", hardcorePvpRuleset: "", normalRuleset: "", specPresets: {},
    statLabels: {}, unknownIconId: 134400, favorVendorIds: [], favorFactionIds: {}, capitals: {}, weaponSkills: []
  };
}

beforeEach(function setGameRules() {
  window.GAME_RULES = gameRules();
});

function iconOf(fields: Partial<Item>) {
  const item: Item = Object.assign({ id: 1, name: "Sample", quality: "RARE", slot: "", itemSubclass: "", stats: {}, effects: [] }, fields);
  return mount(ItemIcon, { props: { item: item, size: "large" } });
}

test("an item from the simulator gets its icon from Blizzard by name", function iconByName() {
  expect(iconOf({ iconName: "inv_axe_02" }).find("img").attributes("src")).toBe(ICONS + "inv_axe_02.jpg");
});

test("a numbered simulator icon is asked for by its number", function iconByNumber() {
  expect(iconOf({ iconName: "unknown_8382581" }).find("img").attributes("src")).toBe(ICONS + "8382581.jpg");
});

test("an icon Blizzard doesn't have turns into the question mark", async function iconFallsBack() {
  const icon = iconOf({ iconName: "trade_archaeology_insect-in-amber" });
  await icon.find("img").trigger("error");
  expect(icon.find("img").attributes("src")).toBe(ICONS + "134400.jpg");
});

test("the icon shows the item's quality", function iconQuality() {
  expect(iconOf({ icon: 135274 }).find("img").classes()).toEqual(["item-icon", "large", "quality-rare"]);
});
