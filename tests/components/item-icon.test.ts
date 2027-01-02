import { beforeEach, expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import ItemIcon from "../../web/src/components/ItemIcon.vue";
import type { GameRules, Item } from "../../web/src/types.ts";

const ICONS = "https://render.worldofwarcraft.com/forever-eu/icons/56/";

function gameRules(): GameRules {
  return {
    equipmentSlots: [], classProficiencies: {}, classSpecs: {}, specs: {},
    feralSpecs: { cat: "", bear: "" }, talentTreeOrder: {}, playstyles: {},
    defaultPlaystyle: "", pvpRuleset: "", rpRuleset: "", rpPvpRuleset: "", hardcoreRuleset: "", hardcorePvpRuleset: "", normalRuleset: "", talentPlaces: {}, specPresets: {},
    statLabels: {}, unknownIconId: 134400, favorVendorIds: [], favorFactionIds: {}, replacedQuestIds: [], capitals: {}, weaponSkills: [], rankQuests: {}
  };
}

beforeEach(function setGameRules() {
  window.GAME_RULES = gameRules();
});

function iconOf(fields: Partial<Item>) {
  const item: Item = Object.assign({ id: 1, name: "Sample", quality: "RARE", slot: "", itemSubclass: "", stats: {}, effects: [] }, fields);
  return mount(ItemIcon, { props: { item: item, size: "large" } });
}

test("an item's icon is asked from Blizzard by its number", function iconByNumber() {
  expect(iconOf({ icon: 8382581 }).find("img").attributes("src")).toBe(ICONS + "8382581.jpg");
});

test("an icon Blizzard doesn't have turns into the question mark", async function iconFallsBack() {
  const icon = iconOf({ icon: 8382581 });
  await icon.find("img").trigger("error");
  expect(icon.find("img").attributes("src")).toBe(ICONS + "134400.jpg");
});

test("the icon shows the item's quality", function iconQuality() {
  expect(iconOf({ icon: 135274 }).find("img").classes()).toEqual(["item-icon", "large", "quality-rare"]);
});
