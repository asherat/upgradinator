import { expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { ComparisonRow } from "../../web/src/ui/profession-comparison.ts";

vi.mock("../../web/src/ui/profession-comparison.ts", function professionComparisonMock() {
  return { COMPARED_RANGES: ["1 → 150", "1 → 225", "1 → 300"] };
});

const ProfessionComparison = (await import("../../web/src/components/ProfessionComparison.vue")).default;

const TAILORING: ComparisonRow = {
  key: "Tailoring",
  name: "Tailoring",
  choosable: true,
  cells: [
    { key: 150, copper: 4200, hasCost: true, earns: true },
    { key: 225, copper: 150000, hasCost: true, earns: false },
    { key: 300, copper: 0, hasCost: false, earns: false }
  ]
};

const ENGINEERING: ComparisonRow = {
  key: "Engineering",
  name: "Engineering",
  choosable: false,
  cells: [
    { key: 150, copper: 90000, hasCost: true, earns: false },
    { key: 225, copper: 310000, hasCost: true, earns: false },
    { key: 300, copper: 870000, hasCost: true, earns: false }
  ]
};

function comparison(rows: ComparisonRow[]) {
  return mount(ProfessionComparison, {
    props: { rows: rows, place: "Normal · Horde", note: "minus what a vendor pays for what you make" },
    global: { stubs: { MoneyAmount: true } }
  });
}

test("the table has a column per skill range and a row per profession, in the order given", function tableShape() {
  const view = comparison([TAILORING, ENGINEERING]);
  const headings = view.findAll("thead th");
  expect(headings.map(function textOf(heading) { return heading.text(); })).toEqual(["Profession", "1 → 150", "1 → 225", "1 → 300"]);
  expect(headings.map(function scopeOf(heading) { return heading.attributes("scope"); })).toEqual(["col", "col", "col", "col"]);
  const names = view.findAll("tbody th");
  expect(names.map(function textOf(name) { return name.text(); })).toEqual(["Tailoring", "Engineering"]);
  expect(names[0].attributes("scope")).toBe("row");
  expect(view.findAll("tbody tr")[1].findAll("td").length).toBe(3);
});

test("the line above the table names the auction house and what the costs leave out", function introLine() {
  const text = comparison([TAILORING]).find("p.muted").text();
  expect(text).toContain("Today's prices on the Normal · Horde auction house, minus what a vendor pays for what you make, cheapest to 300 first.");
  expect(text).toContain("Cooking and First Aid aren't listed");
});

test("a range that costs gold shows the amount alone", function costCell() {
  const cell = comparison([TAILORING]).findAll("tbody td")[1];
  expect(cell.find("money-amount-stub").attributes("copper")).toBe("150000");
  expect(cell.find(".verdict-good").exists()).toBe(false);
  expect(cell.text()).toBe("");
});

test("a range that earns gold shows the amount in green as money back", function earnsCell() {
  const earned = comparison([TAILORING]).findAll("tbody td")[0].find(".verdict-good");
  expect(earned.text()).toBe("+ back");
  expect(earned.find("money-amount-stub").attributes("copper")).toBe("4200");
});

test("a range without prices says so instead of an amount", function noPriceCell() {
  const cell = comparison([TAILORING]).findAll("tbody td")[2];
  expect(cell.find("span.muted").text()).toBe("no prices");
  expect(cell.find("money-amount-stub").exists()).toBe(false);
});

test("clicking a profession the character can take chooses it, and one it can't is plain text", async function choosesProfession() {
  const view = comparison([TAILORING, ENGINEERING]);
  const names = view.findAll("tbody th");
  expect(names[1].find("button").exists()).toBe(false);
  expect(names[1].find("span").text()).toBe("Engineering");
  expect(names[0].find("button").classes()).toContain("link");
  await names[0].find("button").trigger("click");
  expect(view.emitted("choose")).toEqual([["Tailoring"]]);
  expect(view.emitted("hide")).toBeUndefined();
});

test("Hide closes the comparison without choosing anything", async function hides() {
  const view = comparison([TAILORING]);
  const hide = view.find(".guide-comparison-head button");
  expect(hide.text()).toBe("Hide");
  await hide.trigger("click");
  expect(view.emitted("hide")).toEqual([[]]);
  expect(view.emitted("choose")).toBeUndefined();
});
