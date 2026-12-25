import { beforeEach, expect, test, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import type { VueWrapper } from "@vue/test-utils";

const calls = vi.hoisted(function sharedCalls() {
  const added: [number, string][] = [];
  const byName: [string, string][] = [];
  return { added: added, byName: byName, loads: 0 };
});

const SUGGESTIONS = [
  { itemId: 7001, name: "Black Mageweave Vest", before: "", match: "Bla", after: "ck Mageweave Vest", qualityClass: "quality-uncommon", professions: "Tailoring" },
  { itemId: 7002, name: "Gloves of the Black Swamp", before: "Gloves of the ", match: "Bla", after: "ck Swamp", qualityClass: "quality-rare", professions: "Leatherworking" }
];

vi.mock("../../web/src/ui/crafting-page.ts", function craftingPageMock() {
  return {
    searchSuggestions: function suggestions(text: string) {
      if (text.trim().length < 2) {
        return [];
      }
      return SUGGESTIONS;
    },
    addItem: function add(itemId: number, quantity: string) { calls.added.push([itemId, quantity]); },
    addByName: function addNamed(name: string, quantity: string) { calls.byName.push([name, quantity]); return true; }
  };
});
vi.mock("../../web/src/ui/item-data.ts", function itemDataMock() {
  return { loadItemData: function load() { calls.loads += 1; } };
});
vi.mock("../../web/src/ui/item-tooltip.ts", function itemTooltipMock() {
  return { craftedItemTooltip: function tooltip(itemId: number) { return { title: "Item " + itemId, titleClass: "", subtitle: "", lines: [] }; } };
});
vi.mock("../../web/src/crafting-plan.ts", function craftingPlanMock() {
  return { craftingItem: function item(itemId: number) { return { id: itemId, name: "Item " + itemId, quality: "UNCOMMON", icon: 1 }; } };
});

const CraftingItemSearch = (await import("../../web/src/components/CraftingItemSearch.vue")).default;

beforeEach(function resetCalls() {
  calls.added.length = 0;
  calls.byName.length = 0;
  calls.loads = 0;
});

function searchField(view: VueWrapper): HTMLInputElement {
  return view.find<HTMLInputElement>("#crafting-search").element;
}

function search() {
  return mount(CraftingItemSearch, { global: { stubs: { ItemIcon: true } } });
}

test("nothing is listed until two letters are typed", async function shortText() {
  const view = search();
  await view.find("#crafting-search").trigger("focus");
  expect(view.find(".item-search-list").exists()).toBe(false);
  await view.find("#crafting-search").setValue("b");
  expect(view.find(".item-search-list").exists()).toBe(false);
  await view.find("#crafting-search").setValue("bla");
  const options = view.findAll(".item-search-option");
  expect(options).toHaveLength(2);
  expect(options[1].find("b").text()).toBe("Bla");
  expect(options[1].find(".item-search-profession").text()).toBe("Leatherworking");
  expect(view.find("#crafting-search").attributes("aria-expanded")).toBe("true");
});

test("arrow down and Enter add the highlighted item with the quantity", async function keyboard() {
  const view = search();
  await view.find("#crafting-search-quantity").setValue("3");
  await view.find("#crafting-search").setValue("bla");
  await view.find("#crafting-search").trigger("keydown", { key: "ArrowDown" });
  await view.find("#crafting-search").trigger("keydown", { key: "ArrowDown" });
  expect(view.findAll(".item-search-option")[1].classes()).toContain("is-highlighted");
  expect(view.find("#crafting-search").attributes("aria-activedescendant")).toBe("crafting-search-option-1");
  await view.find("#crafting-search").trigger("keydown", { key: "Enter" });
  expect(calls.added).toEqual([[7002, "3"]]);
  expect(searchField(view).value).toBe("");
});

test("the list scrolls along with the highlight, only as far as needed, also when an arrow key opens it again", async function followsHighlight() {
  const scrolled: string[] = [];
  const scrolling = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function record(this: Element, options) { scrolled.push(this.id + " " + JSON.stringify(options)); });
  const view = mount(CraftingItemSearch, { attachTo: document.body, global: { stubs: { ItemIcon: true } } });
  await view.find("#crafting-search").setValue("bla");
  for (const key of ["ArrowDown", "ArrowDown", "ArrowUp", "Escape", "ArrowDown"]) {
    await view.find("#crafting-search").trigger("keydown", { key: key });
  }
  await flushPromises();
  expect(scrolled).toEqual([0, 1, 0, 1].map(function optionAt(index) { return "crafting-search-option-" + index + " {\"block\":\"nearest\"}"; }));
  view.unmount();
  scrolling.mockRestore();
});

test("clicking a suggestion fills the field and shows its icon, and Add adds it", async function clicking() {
  const view = search();
  await view.find("#crafting-search").setValue("bla");
  await view.findAll(".item-search-option")[0].trigger("mousedown");
  expect(searchField(view).value).toBe("Black Mageweave Vest");
  expect(view.find(".item-search-list").exists()).toBe(false);
  expect(view.find(".item-search-icon").classes()).toContain("is-chosen");
  await view.find("#crafting-add-button").trigger("click");
  expect(calls.added).toEqual([[7001, "1"]]);
});

test("pointing at a suggestion, or picking it with the arrow keys, shows its stats beside the list", async function stats() {
  const view = search();
  await view.find("#crafting-search").setValue("bla");
  expect(view.find(".item-search-tooltip").exists()).toBe(false);
  await view.findAll(".item-search-option")[1].trigger("mousemove");
  expect(view.find(".item-search-tooltip .tooltip-title").text()).toBe("Item 7002");
  expect(calls.loads).toBe(1);
  await view.find("#crafting-search").trigger("keydown", { key: "ArrowDown" });
  expect(view.find(".item-search-tooltip .tooltip-title").text()).toBe("Item 7001");
});

test("scrolling the list with the wheel shows the row that comes under the mouse, scrolling it with the arrow keys doesn't", async function scrolledUnderMouse() {
  const view = search();
  await view.find("#crafting-search").setValue("bla");
  await view.find("#crafting-search").trigger("keydown", { key: "ArrowDown" });
  await view.findAll(".item-search-option")[1].trigger("mouseenter");
  expect(view.find(".item-search-tooltip .tooltip-title").text()).toBe("Item 7001");
  await view.find(".item-search-list").trigger("wheel");
  await view.findAll(".item-search-option")[1].trigger("mouseenter");
  expect(view.find(".item-search-tooltip .tooltip-title").text()).toBe("Item 7002");
  await view.find("#crafting-search").trigger("keydown", { key: "ArrowUp" });
  await view.findAll(".item-search-option")[1].trigger("mouseenter");
  expect(view.find(".item-search-tooltip .tooltip-title").text()).toBe("Item 7001");
});

test("pressing Add while suggestions show closes the list and adds what was typed", async function addWhileListed() {
  const view = search();
  await view.find("#crafting-search-quantity").setValue("2");
  await view.find("#crafting-search").setValue("Linen Bandage");
  expect(view.find(".item-search-list").exists()).toBe(true);
  await view.find("#crafting-search").trigger("blur");
  expect(view.find(".item-search-list").exists()).toBe(false);
  await view.find("#crafting-add-button").trigger("click");
  expect(calls.byName).toEqual([["Linen Bandage", "2"]]);
  expect(searchField(view).value).toBe("");
});

test("a full name typed without picking still adds by name, and Escape closes the list", async function typedName() {
  const view = search();
  await view.find("#crafting-search").setValue("Linen Bandage");
  await view.find("#crafting-search").trigger("keydown", { key: "Escape" });
  expect(view.find(".item-search-list").exists()).toBe(false);
  await view.find("#crafting-add-button").trigger("click");
  expect(calls.byName).toEqual([["Linen Bandage", "1"]]);
});
