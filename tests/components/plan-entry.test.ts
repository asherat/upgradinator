import { expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { PlanEntry } from "../../web/src/ui/gear-plan.ts";
import type { Snapshot } from "../../web/src/types.ts";

vi.mock("../../web/src/ui/gear-plan.ts", function gearPlanMock() {
  return {
    removePick: function remove() {
      return undefined;
    }
  };
});

const PlanEntryComponent = (await import("../../web/src/components/PlanEntry.vue")).default;

function craftEntry(patternNote: string): PlanEntry {
  return {
    key: "entry", slotKey: "FEET", slotLabel: "Feet", item: { id: 1, name: "Mender's Leather Boots", quality: "RARE", slot: "FEET", itemSubclass: "Leather", stats: {}, effects: [] },
    kind: "craft", source: { type: "craft", profession: "Leatherworking", recipeId: 1, reagents: [], learning: { way: "favor", price: 0, favor: 90, reputation: null } },
    price: 2500, offPathNote: "", trainingNote: "", patternNote: patternNote
  };
}

function mountEntry(patternNote: string) {
  return mount(PlanEntryComponent, { props: { entry: craftEntry(patternNote), snapshot: {} as Snapshot }, global: { stubs: { ItemIcon: true, MoneyAmount: true, QuestSteps: true, SourceLine: true, WowheadLink: true } } });
}

test("a craft pick whose pattern costs Favor shows its source line, and a standing it still needs in red", function favorCraftEntry() {
  const plain = mountEntry("");
  expect(plain.find("source-line-stub").exists()).toBe(true);
  expect(plain.find(".option-off-path-note").exists()).toBe(false);
  const needing = mountEntry("Pattern: Requires Durotar Supply and Logistics - Honored (you're Friendly)");
  expect(needing.find(".option-off-path-note").text()).toBe("Pattern: Requires Durotar Supply and Logistics - Honored (you're Friendly)");
});
