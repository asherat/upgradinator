import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { planNodeOf, planOf } from "../helpers/plan-nodes.ts";

const shared = vi.hoisted(function sharedState() {
  const shared: boolean[] = [];
  const page = { hasPlans: false, hasBought: false, boughtRows: [] as unknown[], hasCrafted: false, craftedRows: [] as unknown[], isShared: true, isLocked: false, totals: { shopping: [], taking: [], professions: [], total: 0, missing: false }, learning: 0 };
  return { shared: shared, page: page };
});

vi.mock("../../web/src/ui/crafting-page.ts", function craftingPageMock() {
  return {
    craftingPageView: function pageView() { return shared.page; },
    shareMaterials: function share(isShared: boolean) { shared.shared.push(isShared); }
  };
});

const CraftingPage = (await import("../../web/src/components/CraftingPage.vue")).default;

const STUBS = { CraftingItemSearch: true, FolderPermissionNotice: true, MissingDataNotices: true, DataStatusChip: true, CraftingEntry: true, CraftingSummary: true };

function row(index: number, itemId: number, moveUp: number | null, moveDown: number | null) {
  return { key: index + ":" + itemId, index: index, plan: planOf(planNodeOf({ itemId: itemId }), null), moveUp: moveUp, moveDown: moveDown };
}

beforeEach(function resetPage() {
  shared.shared.length = 0;
  Object.assign(shared.page, { hasPlans: false, hasBought: false, boughtRows: [], hasCrafted: false, craftedRows: [], isShared: true, isLocked: false });
});

function page() {
  return mount(CraftingPage, { global: { stubs: STUBS } });
}

test("an empty list says how to fill it", function emptyList() {
  const view = page();
  expect(view.find("#crafting-empty").attributes("hidden")).toBeUndefined();
  expect(view.findAll("crafting-entry-stub")).toHaveLength(0);
});

test("items that need no crafting come first under their own title, without moves, then the crafts", function groupedList() {
  Object.assign(shared.page, { hasPlans: true, hasBought: true, boughtRows: [row(1, 2318, null, null)], hasCrafted: true, craftedRows: [row(0, 5000, null, 2), row(2, 5001, 0, null)] });
  const view = page();
  expect(view.find("#crafting-empty").attributes("hidden")).toBeDefined();
  expect(view.findAll(".crafting-group-title").map(function textOf(title) { return title.text(); })).toEqual(["No crafting needed: buy it or use what you have", "To craft"]);
  const entries = view.findAll("crafting-entry-stub");
  expect(entries.map(function placeOf(entry) { return [entry.attributes("index"), entry.attributes("moveup"), entry.attributes("movedown")]; })).toEqual([["1", undefined, undefined], ["0", undefined, "2"], ["2", "0", undefined]]);
});

test("with only crafts there is no group title, and the sharing switch reports what changed", async function onlyCrafts() {
  Object.assign(shared.page, { hasPlans: true, hasCrafted: true, craftedRows: [row(0, 5000, null, null)] });
  const view = page();
  expect(view.find(".crafting-group-title").exists()).toBe(false);
  const sharing = view.find<HTMLInputElement>(".crafting-share input");
  expect(sharing.element.checked).toBe(true);
  await sharing.setValue(false);
  expect(shared.shared).toEqual([false]);
});

test("the sharing switch is off limits while your characters' materials aren't used", function sharingLocked() {
  Object.assign(shared.page, { hasPlans: true, hasCrafted: true, craftedRows: [row(0, 5000, null, null)], isLocked: true });
  expect(page().find<HTMLInputElement>(".crafting-share input").element.disabled).toBe(true);
});
