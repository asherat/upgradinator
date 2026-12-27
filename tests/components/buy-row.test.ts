import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { Candidate, Item } from "../../web/src/types.ts";

const calls = vi.hoisted(function sharedCalls() {
  const toggled: unknown[][] = [];
  const hidden: number[] = [];
  const shared: { toggled: unknown[][]; hidden: number[]; view: Record<string, unknown>; pickView: Record<string, unknown> } = { toggled: toggled, hidden: hidden, view: {}, pickView: {} };
  return shared;
});

vi.mock("../../web/src/ui/buy-list.ts", function buyListMock() {
  return {
    buyRowView: function view() { return calls.view; },
    buyRowPickView: function pickView() { return calls.pickView; }
  };
});
vi.mock("../../web/src/ui/gear-plan.ts", function gearPlanMock() {
  return { toggleBuy: function toggle(slotKey: string, candidate: Candidate) { calls.toggled.push([slotKey, candidate.item]); } };
});
vi.mock("../../web/src/ui/not-interested.ts", function notInterestedMock() {
  return { hideItem: function hide(itemId: number) { calls.hidden.push(itemId); } };
});

const BuyRow = (await import("../../web/src/components/BuyRow.vue")).default;

const SHOTGUN: Item = { id: 7, name: "Old Shotgun", quality: "RARE", slot: "RANGEDRIGHT", itemSubclass: "Gun", stats: {}, effects: [], enchantId: 3 };

beforeEach(function resetCalls() {
  calls.toggled.length = 0;
  calls.hidden.length = 0;
  calls.view = {
    tooltip: { title: "", titleClass: "", subtitle: "", lines: [] },
    lines: ["+ Sharp Scope"],
    wear: "22 to 27",
    cost: { text: "", copper: 54100, enchantCopper: 5000, materials: undefined, goldShortText: "" },
    gain: { share: "+12%", amount: "+7.9 attack power", className: "upgrade-gain gain-positive" },
    notes: null,
    notInterestedLabel: "Not interested in Old Shotgun"
  };
  calls.pickView = { rowClass: "upgrade-option buy-row", picked: false, button: { icon: "plus", label: "Add Old Shotgun to your plan" } };
});

function row() {
  return mount(BuyRow, {
    props: {
      candidate: { item: SHOTGUN, availableLevel: 22, routeLeg: null, gain: 7.9, buy: { enchant: null, itemCost: null, replacedAt: null, anySuffix: false, worn: false, source: null, worth: 0 } },
      character: { slug: "test", displayName: "Test" },
      snapshot: { level: 20, className: "Hunter", factionType: "HORDE", ruleset: "Normal", equipment: {}, professions: [], reputations: {} },
      slotDefinition: { key: "RANGED", label: "Ranged", column: "bottom", itemSlots: [] }
    },
    global: { stubs: { ItemIcon: true, WowheadLink: true, ComparisonTooltip: true, MoneyAmount: true } }
  });
}

test("a row shows the item with its enchant under it, when to wear it, what both cost and the gain", function rowCells() {
  const view = row();
  expect(view.find("li").classes()).toEqual(["upgrade-option", "buy-row"]);
  expect(view.find(".upgrade-title wowhead-link-stub").exists()).toBe(true);
  expect(view.find(".upgrade-item comparison-tooltip-stub").exists()).toBe(true);
  expect(view.findAll(".upgrade-meta").map(function textOf(line) { return line.text(); })).toEqual(["+ Sharp Scope"]);
  expect(view.find(".buy-wear").text()).toBe("22 to 27");
  expect(view.findAll(".buy-cost money-amount-stub").map(function copperOf(amount) { return [amount.attributes("copper"), amount.attributes("short")]; })).toEqual([["54100", "true"], ["5000", "true"]]);
  expect(view.find(".buy-enchant-cost").text()).toBe("+");
  expect(view.find(".buy-enchant-cost").attributes("title")).toBeUndefined();
  expect(view.find(".upgrade-gain strong").text()).toBe("+12%");
  expect(view.find(".upgrade-gain small").text()).toBe("+7.9 attack power");
  expect(view.find(".upgrade-notes").exists()).toBe(false);
});

test("a price for any suffix reads from, and the enchant's cost names its materials on hover", function anySuffixPrice() {
  calls.view.cost = { text: "from ", copper: 4500, enchantCopper: 700, materials: "2 Strange Dust, 1 Lesser Magic Essence", goldShortText: "" };
  const cost = row().find(".buy-cost");
  expect(cost.findAll(":scope > span")[0].text()).toBe("from");
  expect(cost.find("money-amount-stub").attributes("copper")).toBe("4500");
  expect(cost.find(".buy-enchant-cost").attributes("title")).toBe("2 Strange Dust, 1 Lesser Magic Essence");
});

test("gear you have says Yours instead of a price, and where it is", function ownedGear() {
  calls.view.cost = { text: "Yours", copper: null, enchantCopper: null, materials: undefined, goldShortText: "" };
  calls.view.lines = ["+ Agility +7, by Mira", "You have it, in your bank"];
  const view = row();
  expect(view.find(".buy-cost").text()).toBe("Yours");
  expect(view.find(".buy-cost money-amount-stub").exists()).toBe(false);
  expect(view.findAll(".upgrade-meta").map(function textOf(line) { return line.text(); })).toEqual(["+ Agility +7, by Mira", "You have it, in your bank"]);
});

test("an item and enchant that cost more than you have get the red coin with your gold", function tooExpensive() {
  expect(row().find(".upgrade-too-expensive").exists()).toBe(false);
  calls.view.cost = { text: "", copper: 54100, enchantCopper: 5000, materials: undefined, goldShortText: "More than the 3g you have" };
  const warning = row().find(".buy-cost .upgrade-too-expensive");
  expect(warning.attributes("title")).toBe("More than the 3g you have");
  expect(warning.text()).toBe("More than the 3g you have");
});

test("the button or the row picks the item with its enchant, while not interested only hides it", async function picking() {
  const view = row();
  expect(view.find(".pick-toggle").attributes("aria-label")).toBe("Add Old Shotgun to your plan");
  expect(view.find(".pick-toggle").attributes("aria-pressed")).toBe("false");
  await view.find(".pick-toggle").trigger("click");
  await view.find(".buy-wear").trigger("click");
  expect(calls.toggled).toEqual([["RANGED", SHOTGUN], ["RANGED", SHOTGUN]]);
  const hide = view.find(".upgrade-more button");
  expect(hide.attributes("aria-label")).toBe("Not interested in Old Shotgun");
  await hide.trigger("click");
  expect(calls.hidden).toEqual([7]);
  expect(calls.toggled.length).toBe(2);
});

test("gear you wear has no buttons, and a click on it picks nothing", async function wornRow() {
  calls.pickView = { rowClass: "upgrade-option buy-row is-worn", picked: false, button: null };
  calls.view.cost = { text: "", copper: null, enchantCopper: 700, materials: undefined, goldShortText: "" };
  const view = row();
  expect(view.find("li").classes()).toContain("is-worn");
  expect(view.find("button").exists()).toBe(false);
  expect(view.findAll(".buy-cost > span").length).toBe(1);
  expect(view.find(".buy-enchant-cost").exists()).toBe(true);
  await view.find("li").trigger("click");
  expect(calls.toggled).toEqual([]);
});

test("what an item needs first and a set bonus it would break show under the row", function rowNotes() {
  calls.view.notes = { requirements: ["Train Guns first"], setBreak: "Breaks Embrace of the Viper (3 worn)" };
  const notes = row().find(".upgrade-notes");
  expect(notes.find(".upgrade-requirement").text()).toBe("Train Guns first");
  expect(notes.find(".upgrade-set-break").text()).toBe("Breaks Embrace of the Viper (3 worn)");
});
