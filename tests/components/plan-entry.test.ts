import { expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { PlanEntry } from "../../web/src/ui/gear-plan.ts";
import type { EnchantChoice, Snapshot } from "../../web/src/types.ts";

vi.mock("../../web/src/ui/gear-plan.ts", function gearPlanMock() {
  return {
    removePick: function remove() {
      return undefined;
    }
  };
});

const PlanEntryComponent = (await import("../../web/src/components/PlanEntry.vue")).default;

function craftEntry(reputationNote: string): PlanEntry {
  return {
    key: "entry", slotKey: "FEET", slotLabel: "Feet", item: { id: 1, name: "Mender's Leather Boots", quality: "RARE", slot: "FEET", itemSubclass: "Leather", stats: {}, effects: [] },
    kind: "craft", source: { type: "craft", profession: "Leatherworking", recipeId: 1, reagents: [], learning: { way: "favor", price: 0, favor: 90 } },
    price: 2500, enchant: null, offPathNote: "", trainingNote: "", reputationNote: reputationNote
  };
}

function mountEntry(reputationNote: string) {
  return mountPlanEntry(craftEntry(reputationNote));
}

function mountPlanEntry(entry: PlanEntry) {
  return mount(PlanEntryComponent, { props: { entry: entry, snapshot: {} as Snapshot }, global: { stubs: { ItemIcon: true, MoneyAmount: true, QuestSteps: true, SourceLine: true, WowheadLink: true } } });
}

test("a craft pick whose pattern costs Favor shows its source line, and a standing it still needs in red", function favorCraftEntry() {
  const plain = mountEntry("");
  expect(plain.find("source-line-stub").exists()).toBe(true);
  expect(plain.find(".option-off-path-note").exists()).toBe(false);
  const needing = mountEntry("Pattern: Requires Durotar Supply and Logistics - Honored (you're Friendly)");
  expect(needing.find(".option-off-path-note").text()).toBe("Pattern: Requires Durotar Supply and Logistics - Honored (you're Friendly)");
});

test("a pick's enchant says who makes it, its cost, and its materials on hover", function enchantLine() {
  const entry = craftEntry("");
  expect(mountPlanEntry(entry).find(".plan-entry-enchant").exists()).toBe(false);
  const choice: EnchantChoice = { enchantId: 5, isKit: false, name: "Stamina +7", maker: { kind: "alt", name: "Mira" }, cost: 700, materials: [{ id: 10, quantity: 2 }] };
  window.FOREVER_CRAFTING_ITEMS = { 10: { name: "Soul Dust", quality: "COMMON", icon: null } };
  entry.enchant = { enchantId: 5, choice: choice };
  const line = mountPlanEntry(entry).find(".plan-entry-enchant");
  expect(line.text()).toBe("+ Stamina +7, by Mira:");
  expect(line.attributes("title")).toBe("2 Soul Dust");
  expect(line.find("money-amount-stub").attributes("copper")).toBe("700");
});

test("an enchant nobody can make now is still named, without a cost", function unavailableEnchant() {
  const entry = craftEntry("");
  window.FOREVER_ENCHANTS = { effects: { 5: { text: "Stamina +7" } }, recipes: {}, items: {}, fits: [] };
  entry.enchant = { enchantId: 5, choice: null };
  const line = mountPlanEntry(entry).find(".plan-entry-enchant");
  expect(line.text()).toBe("+ Stamina +7");
  expect(line.find("money-amount-stub").exists()).toBe(false);
});
