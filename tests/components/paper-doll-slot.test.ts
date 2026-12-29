import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { Candidate, Item, Snapshot, UpgradeOptions } from "../../web/src/types.ts";
import type { Tooltip } from "../../web/src/ui/tooltip.ts";

const plan = vi.hoisted(function sharedPlan() {
  const picks: { slotDefinition: { key: string }; item: Item }[] = [];
  return { picks: picks };
});

vi.mock("../../web/src/ui/gear-plan.ts", function gearPlanMock() {
  return {
    characterPlan: function planOf() { return {}; },
    planOwner: function ownerOf() { return {}; }
  };
});
vi.mock("../../web/src/plan-picks.ts", function planPicksMock() {
  return { plannedPicks: function picksOf() { return plan.picks; } };
});
vi.mock("../../web/src/plan-copies.ts", function planCopiesMock() {
  return { itemOfPick: function itemOf(planned: { item: Item }) { return planned.item; } };
});
vi.mock("../../web/src/ui/upgrade-card.ts", function upgradeCardMock() {
  return {
    comparisonTooltip: function comparison(_slot: unknown, _snapshot: unknown, _character: unknown, candidate: Candidate): Tooltip { return { title: candidate.item.name, titleClass: "", subtitle: "", lines: [] }; },
    itemTooltip: function equipped(item: Item): Tooltip { return { title: item.name, titleClass: "", subtitle: "", lines: [] }; },
    slotGainBadge: function badge() { return "+10%"; }
  };
});
vi.mock("../../web/src/scoring.ts", function scoringMock() {
  return { mainHandSwing: function swing() { return null; } };
});

const PaperDollSlot = (await import("../../web/src/components/PaperDollSlot.vue")).default;

beforeEach(function resetPlan() {
  plan.picks.length = 0;
});

function itemNamed(id: number, name: string, quality: string): Item {
  return { id: id, name: name, quality: quality, slot: "", itemSubclass: "", stats: {}, effects: [] };
}

function candidateOf(item: Item): Candidate {
  return { item: item, availableLevel: 0, routeLeg: null, gain: 92 };
}

function optionsOf(item: Item): UpgradeOptions {
  return {
    slotDefinition: { key: "MAIN_HAND", label: "Main hand", column: "bottom", itemSlots: [] },
    best: candidateOf(item), quicker: null, onTheWay: null, priority: 0
  };
}

const MACE = itemNamed(1, "Bigger Rock on Bigger Stick", "RARE");
const UPGRADE = itemNamed(2, "Taran Icebreaker", "EPIC");

function snapshotWith(equipment: Snapshot["equipment"]): Snapshot {
  return { level: 60, className: "Druid", factionType: "HORDE", ruleset: "Normal", equipment: equipment, professions: [], reputations: {} };
}

function slot(equipment: Snapshot["equipment"], options: UpgradeOptions | null) {
  return mount(PaperDollSlot, {
    props: {
      slotDefinition: { key: "MAIN_HAND", label: "Main hand", column: "bottom", itemSlots: [] },
      snapshot: snapshotWith(equipment),
      character: { slug: "test", displayName: "Test" },
      options: options
    },
    global: { stubs: { ItemIcon: true } }
  });
}

function tooltipLabels(view: ReturnType<typeof slot>): string[] {
  return view.findAll(".tooltip-label").map(function textOf(label) { return label.text(); });
}

test("a slot with an upgrade shows its gain and jumps to its upgrades, comparing what you wear with the best one", function upgradeSlot() {
  const view = slot({ MAIN_HAND: MACE }, optionsOf(UPGRADE));
  expect(view.find(".slot-badge-gain").text()).toBe("+10%");
  expect(view.find(".slot-badge-picked").exists()).toBe(false);
  expect(view.find("a").attributes("href")).toBe("#upgrade-MAIN_HAND");
  expect(tooltipLabels(view)).toEqual(["Equipped", "Best upgrade"]);
  expect(view.findAll(".tooltip-title").map(function titleOf(title) { return title.text(); })).toEqual(["Bigger Rock on Bigger Stick", "Taran Icebreaker"]);
  expect(view.find("a").attributes("aria-label")).toBe("Main hand: Bigger Rock on Bigger Stick. Best upgrade +10%");
});

test("a slot with a pick shows the tick and compares with the pick", function pickedSlot() {
  plan.picks.push({ slotDefinition: { key: "MAIN_HAND" }, item: UPGRADE });
  const view = slot({ MAIN_HAND: MACE }, optionsOf(UPGRADE));
  expect(view.find(".slot-badge-picked").text()).toBe("✓");
  expect(view.find(".slot-badge-gain").exists()).toBe(false);
  expect(tooltipLabels(view)).toEqual(["Equipped", "In your plan"]);
  expect(view.find("a").attributes("aria-label")).toContain("In your plan: Taran Icebreaker");
});

test("an empty slot shows its pick, or else its best upgrade, faded in the slot", function ghostSlot() {
  const upgradeOnly = slot({}, optionsOf(UPGRADE));
  expect(upgradeOnly.find(".slot-ghost item-icon-stub").exists()).toBe(true);
  expect(upgradeOnly.find(".icon-empty").exists()).toBe(false);
  plan.picks.push({ slotDefinition: { key: "MAIN_HAND" }, item: MACE });
  const picked = slot({}, optionsOf(UPGRADE));
  expect(picked.find(".slot-ghost item-icon-stub").exists()).toBe(true);
  expect(picked.find(".slot-badge-picked").exists()).toBe(true);
});

test("an empty slot without upgrades says it's empty and goes nowhere", function emptySlot() {
  const view = slot({}, null);
  expect(view.find(".icon-empty").exists()).toBe(true);
  expect(view.find("a").attributes("href")).toBeUndefined();
  expect(tooltipLabels(view)).toEqual(["Equipped"]);
  expect(view.find(".tooltip-subtitle").text()).toBe("Empty");
});
