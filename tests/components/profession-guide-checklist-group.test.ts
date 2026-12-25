import { expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import type { ChecklistGroup, ChecklistLine } from "../../web/src/ui/profession-checklist.ts";
import type { VendorTip } from "../../web/src/profession-stages.ts";
import ProfessionGuideChecklistGroup from "../../web/src/components/ProfessionGuideChecklistGroup.vue";

function line(key: string, done: boolean): ChecklistLine {
  return { key: key, tick: "bought", done: done, label: "Buy", labelStart: "Buy", person: "", personClass: "", labelEnd: "", note: "", items: [], hasCost: true, hasPrice: true, cost: 100, postage: 0, pattern: null };
}

function group(key: string, folds: boolean, lines: ChecklistLine[], vendorTips: VendorTip[] = []): ChecklistGroup {
  return { key: key, number: 2, look: { icon: "", nameClass: "" }, name: "Test Hero", place: "· auction house and vendor", subtitle: "", lines: lines, bags: [], vendorTips: vendorTips, isShop: key === "shop", folds: folds };
}

function mounted(entry: ChecklistGroup) {
  return mount(ProfessionGuideChecklistGroup, {
    props: { group: entry, tickAllLabel: "Tick all", hasMaterials: true, exportName: "Tailoring", toBuy: [], hasToBuy: false },
    global: { stubs: { ClassIcon: true, CraftingItemLabel: true, MoneyAmount: true, ProfessionGuideChecklistLine: true, ShoppingCopyButtons: true } }
  });
}

test("the auction house group stays open with a chevron until everything in it is ticked, then folds", function shopGroupFolds() {
  const open = mounted(group("shop", true, [line("a", true), line("b", false)]));
  expect(open.find("details").attributes("open")).toBeDefined();
  expect(open.find("summary .guide-group-chevron").exists()).toBe(true);
  const folded = mounted(group("shop", true, [line("a", true), line("b", true)]));
  expect(folded.find("details").attributes("open")).toBeUndefined();
  expect(folded.find("summary .guide-group-chevron").exists()).toBe(true);
});

test("a click on a line says whether it was shown done, so one whose tick a newer save ended is ticked again", function linesSayTheirState() {
  const view = mounted(group("Alt", true, [Object.assign(line("mail", false), { tick: "task" }), Object.assign(line("craft", true), { tick: "task" })]));
  for (const shown of view.findAllComponents({ name: "ProfessionGuideChecklistLine" })) {
    shown.vm.$emit("toggle");
  }
  expect(view.emitted("toggleTask")).toEqual([["mail", false], ["craft", true]]);
});

test("the bank and mailbox group is always open and has no chevron", function bankGroupOpen() {
  const bank = mounted(group("bank", false, [line("a", true)]));
  expect(bank.find("details").exists()).toBe(false);
  expect(bank.find("section .guide-group-head").exists()).toBe(true);
  expect(bank.find(".guide-group-chevron").exists()).toBe(false);
});

test("the shopping group says which items to buy if a vendor has them, with the vendor's price, and which to avoid", function vendorTips() {
  const view = mounted(group("shop", true, [line("a", false)], [{ itemId: 4364, buyer: "", price: 43, buy: true }, { itemId: 4404, buyer: "", price: 90, buy: false }, { itemId: 4363, buyer: "", price: 180, buy: true }]));
  const tips = view.find(".guide-group-vendor");
  expect(tips.find(".guide-vendor-buy").text()).toBe("buy");
  expect(tips.find(".guide-vendor-avoid").text()).toBe("avoid");
  expect(tips.findAll("crafting-item-label-stub").map(function itemOf(label) { return label.attributes("itemid"); })).toEqual(["4364", "4363", "4404"]);
  expect(tips.findAll("money-amount-stub").map(function priceOf(amount) { return amount.attributes("copper"); })).toEqual(["43", "180"]);
});

test("the shopping group leaves out the vendor line when no item has one, and a verdict nothing falls under", function noVendorTips() {
  expect(mounted(group("shop", true, [line("a", false)])).find(".guide-group-vendor").exists()).toBe(false);
  const onlyAvoid = mounted(group("shop", true, [line("a", false)], [{ itemId: 4404, buyer: "", price: 90, buy: false }])).find(".guide-group-vendor");
  expect(onlyAvoid.find(".guide-vendor-buy").exists()).toBe(false);
  expect(onlyAvoid.find(".guide-vendor-avoid").exists()).toBe(true);
});
