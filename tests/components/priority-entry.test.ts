import { expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import PriorityEntry from "../../web/src/components/PriorityEntry.vue";
import type { Candidate, Character, Equipment, Item, SlotDefinition, Snapshot } from "../../web/src/types.ts";
import type { PairedUpgradeRow, SlotUpgradeRow, UpgradeRow } from "../../web/src/ui/upgrade-rows.ts";

const STUBS = {
  UpgradeOption: {
    props: ["kind", "candidate", "character", "snapshot", "slotDefinition"],
    template: "<div class=\"option\" :data-kind=\"kind\" :data-slot=\"slotDefinition.key\" :data-character=\"character.slug\" :data-level=\"snapshot.level\">{{ candidate.item.name }}</div>"
  },
  WowheadLink: { props: ["item"], template: "<a class=\"worn\">{{ item.name }}</a>" }
};

const HEAD: SlotDefinition = { key: "HEAD", label: "Head", column: "left", itemSlots: ["HEAD"] };
const RING_ONE: SlotDefinition = { key: "FINGER_1", label: "Ring 1", column: "right", itemSlots: ["FINGER"], pairedWith: "FINGER_2", groupLabel: "Rings" };
const RING_TWO: SlotDefinition = { key: "FINGER_2", label: "Ring 2", column: "right", itemSlots: ["FINGER"], pairedWith: "FINGER_1", groupLabel: "Rings" };

const CHARACTER: Character = { slug: "mira-stonebrook", displayName: "Mira Stonebrook" };

function item(id: number, name: string): Item {
  return { id: id, name: name, quality: "RARE", slot: "", itemSubclass: "", stats: {}, effects: [] };
}

function candidate(id: number, name: string, gain: number): Candidate {
  return { item: item(id, name), availableLevel: 45, routeLeg: null, gain: gain };
}

function wearing(equipment: Equipment): Snapshot {
  return { level: 45, className: "Druid", factionType: "HORDE", ruleset: "Normal", equipment: equipment, professions: [], reputations: {} };
}

function slotRow(slotDefinition: SlotDefinition, best: Candidate | null, offPath: Candidate[]): SlotUpgradeRow {
  return { slotDefinition: slotDefinition, best: best, quicker: null, onTheWay: null, offPath: offPath, priority: 10 };
}

function entry(options: UpgradeRow, snapshot: Snapshot) {
  return mount(PriorityEntry, { props: { options: options, character: CHARACTER, snapshot: snapshot }, global: { stubs: STUBS } });
}

function optionTexts(view: { findAll: (selector: string) => { attributes: (name: string) => string | undefined; text: () => string }[] }): string[] {
  return view.findAll(".option").map(function describe(option) {
    return option.attributes("data-kind") + ": " + option.text();
  });
}

test("a slot shows its name, what you wear now, and its best, quicker and on-your-way upgrades in that order", function singleSlot() {
  const row = slotRow(HEAD, candidate(1, "Helm of Fire", 30), []);
  row.quicker = candidate(2, "Mistscape Wizard Hat", 12);
  row.onTheWay = candidate(3, "Nightscape Headband", 8);
  const view = entry(row, wearing({ HEAD: item(9, "Wolf Rider's Headgear") }));
  const slot = view.find("li.priority");
  expect(slot.attributes("id")).toBe("upgrade-HEAD");
  expect(view.find(".priority-heading span").text()).toBe("Head");
  expect(view.find(".priority-current").text()).toBe("now Wolf Rider's Headgear");
  expect(view.find(".priority-current").classes()).toContain("muted");
  expect(optionTexts(view)).toEqual(["best: Helm of Fire", "quicker: Mistscape Wizard Hat", "onTheWay: Nightscape Headband"]);
  expect(view.find(".priority-part").exists()).toBe(false);
});

test("every row gets the slot, the character and the snapshot it is ranked for", function rowProps() {
  const view = entry(slotRow(HEAD, candidate(1, "Helm of Fire", 30), []), wearing({}));
  const option = view.find(".upgrade-options .option");
  expect(option.attributes("data-slot")).toBe("HEAD");
  expect(option.attributes("data-character")).toBe("mira-stonebrook");
  expect(option.attributes("data-level")).toBe("45");
});

test("a slot with only a best upgrade shows one row, and an empty slot names no worn item", function bestOnlyEmptySlot() {
  const view = entry(slotRow(HEAD, candidate(1, "Helm of Fire", 30), []), wearing({}));
  expect(optionTexts(view)).toEqual(["best: Helm of Fire"]);
  expect(view.find(".priority-current").exists()).toBe(false);
  expect(view.find(".worn").exists()).toBe(false);
});

test("picks you can't reach follow the suggestions, one row each", function offPathAfterSuggestions() {
  const row = slotRow(HEAD, candidate(1, "Helm of Fire", 30), [candidate(4, "Crown of Tyranny", 40), candidate(5, "Gemshard Heart", 22)]);
  row.quicker = candidate(2, "Mistscape Wizard Hat", 12);
  const view = entry(row, wearing({}));
  expect(optionTexts(view)).toEqual(["best: Helm of Fire", "quicker: Mistscape Wizard Hat", "offPath: Crown of Tyranny", "offPath: Gemshard Heart"]);
});

test("a slot with nothing to suggest still lists the picks you can't reach", function offPathOnly() {
  const view = entry(slotRow(HEAD, null, [candidate(4, "Crown of Tyranny", 40)]), wearing({ HEAD: item(9, "Wolf Rider's Headgear") }));
  expect(view.find(".priority-heading span").text()).toBe("Head");
  expect(optionTexts(view)).toEqual(["offPath: Crown of Tyranny"]);
});

test("rings share one heading, with a part per ring that says which one it replaces or that the slot is empty", function pairedSlots() {
  const first = slotRow(RING_ONE, candidate(11, "Band of Flesh", 14), []);
  first.quicker = candidate(12, "Tumultuous Ring", 6);
  const second = slotRow(RING_TWO, candidate(13, "Blackstone Ring", 20), []);
  second.onTheWay = candidate(14, "Lorekeeper's Ring", 7);
  const rings: PairedUpgradeRow = { group: true, slotDefinition: RING_ONE, parts: [first, second], priority: 20 };
  const view = entry(rings, wearing({ FINGER_1: item(19, "Seal of Wrynn") }));
  expect(view.find("li.priority").attributes("id")).toBeUndefined();
  expect(view.find("h3.priority-heading").text()).toBe("Rings");
  const parts = view.findAll(".priority-part");
  expect(parts.map(function idOf(part) { return part.attributes("id"); })).toEqual(["upgrade-FINGER_1", "upgrade-FINGER_2"]);
  expect(parts[0].find(".priority-part-heading").text()).toBe("Replace Seal of Wrynn");
  expect(parts[1].find(".priority-part-heading").text()).toBe("Fill your empty ring 2 slot");
  expect(parts[1].find(".worn").exists()).toBe(false);
  expect(optionTexts(parts[0])).toEqual(["best: Band of Flesh", "quicker: Tumultuous Ring"]);
  expect(optionTexts(parts[1])).toEqual(["best: Blackstone Ring", "onTheWay: Lorekeeper's Ring"]);
  expect(parts.map(function slotOf(part) { return part.find(".option").attributes("data-slot"); })).toEqual(["FINGER_1", "FINGER_2"]);
  expect(view.find(".priority-current").exists()).toBe(false);
});

test("a ring with only a pick you can't reach still gets its part under the shared heading", function pairedOffPath() {
  const rings: PairedUpgradeRow = { group: true, slotDefinition: RING_TWO, parts: [slotRow(RING_TWO, null, [candidate(15, "Ring of Subtlety", 9), candidate(16, "Myrmidon's Signet", 5)])], priority: 9 };
  const view = entry(rings, wearing({ FINGER_2: item(20, "Thrall's Resolve") }));
  expect(view.find("h3.priority-heading").text()).toBe("Rings");
  const parts = view.findAll(".priority-part");
  expect(parts.length).toBe(1);
  expect(parts[0].find(".priority-part-heading").text()).toBe("Replace Thrall's Resolve");
  expect(optionTexts(parts[0])).toEqual(["offPath: Ring of Subtlety", "offPath: Myrmidon's Signet"]);
});
