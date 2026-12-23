import { expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import ProfessionGuideLearnStep from "../../web/src/components/ProfessionGuideLearnStep.vue";
import type { LearnRow } from "../../web/src/ui/profession-step-rows.ts";
import type { RecipeSourceView } from "../../web/src/ui/recipe-sources.ts";

const STUBS = {
  CraftingItemLabel: { props: ["itemId"], template: "<span class=\"item-label\">item {{ itemId }}</span>" },
  MoneyAmount: true
};

function trainerLine(key: number, prefix: string, npcId: number, npcName: string, suffix: string) {
  return { key: key, prefix: prefix, npcUrl: "https://www.wowhead.com/forever/npc=" + npcId, npcName: npcName, suffix: suffix, coordinates: "", mapAttributes: {}, classes: "recipe-source-line", tabIndex: undefined };
}

const ONE_TRAINER: RecipeSourceView = { text: "", lines: [trainerLine(0, "Taught by ", 3363, "Magar", " in Orgrimmar")] };

const TWO_TRAINERS: RecipeSourceView = {
  text: "",
  lines: [trainerLine(0, "Taught by ", 3363, "Magar", " in Orgrimmar"), trainerLine(1, "or ", 4576, "Josef Gregorian", " in Undercity")]
};

const PATTERN_SELLER: RecipeSourceView = {
  text: "",
  lines: [{ key: 0, prefix: "Sold by ", npcUrl: "https://www.wowhead.com/forever/npc=6567", npcName: "Ghok'kah", suffix: " in Dustwallow Marsh", coordinates: " (35.2, 30.8)", mapAttributes: { "data-map-zone": "Dustwallow Marsh" }, classes: "recipe-source-line has-map", tabIndex: 0 }]
};

function trainerRow(source: RecipeSourceView | null): LearnRow {
  return { key: "learn-125", at: 125, tickKey: "learn:125", range: "125", learnable: "", items: [], names: "Silk Headband, Formal White Shirt", cost: 1500, unpaid: [], source: source, done: false };
}

function patternRow(): LearnRow {
  return { key: "learn-190", at: 190, tickKey: "learn:190", range: "190", learnable: "from skill 185", items: [{ key: "7087", itemId: 7087, quantity: "", detail: "" }], names: "", cost: 9000, unpaid: [], source: PATTERN_SELLER, done: false };
}

function learnStep(learn: LearnRow) {
  return mount(ProfessionGuideLearnStep, { props: { learn: learn }, global: { stubs: STUBS } });
}

test("recipes from one trainer are a Learn row at their skill, with the names, the fee and the trainer as a link", function oneTrainer() {
  const view = learnStep(trainerRow(ONE_TRAINER));
  expect(view.find("li").classes()).toEqual(["guide-step", "panel", "guide-learn-step"]);
  expect(view.find(".guide-step-range").text()).toBe("125");
  expect(view.find(".guide-step-title strong").text()).toBe("Learn");
  expect(view.find(".guide-step-title").text()).toContain("Silk Headband, Formal White Shirt");
  expect(view.find(".guide-step-cost money-amount-stub").attributes("copper")).toBe("1500");
  expect(view.find(".guide-check-item").exists()).toBe(false);
  expect(view.find(".guide-check-detail").exists()).toBe(false);
  const sources = view.find(".guide-learn-sources");
  expect(sources.text()).toBe("Taught by Magar in Orgrimmar");
  expect(sources.find("a").attributes("href")).toBe("https://www.wowhead.com/forever/npc=3363");
});

test("a recipe two trainers teach names both, each with its own link", function twoTrainers() {
  const view = learnStep(trainerRow(TWO_TRAINERS));
  const lines = view.findAll(".guide-learn-sources .recipe-source-line");
  expect(lines.map(function textOf(line) { return line.text(); })).toEqual(["Taught by Magar in Orgrimmar", "or Josef Gregorian in Undercity"]);
  expect(view.findAll(".guide-learn-sources a").map(function addressOf(link) { return link.attributes("href"); })).toEqual(["https://www.wowhead.com/forever/npc=3363", "https://www.wowhead.com/forever/npc=4576"]);
});

test("a pattern shows as its item, from which skill it can be learned, its price and who sells it, with a map", function pattern() {
  const view = learnStep(patternRow());
  expect(view.findAll(".guide-check-item .item-label").map(function textOf(label) { return label.text(); })).toEqual(["item 7087"]);
  expect(view.find(".guide-check-detail").text()).toBe("from skill 185");
  expect(view.find(".guide-check-detail").classes()).toContain("muted");
  expect(view.find(".guide-step-cost money-amount-stub").attributes("copper")).toBe("9000");
  const line = view.find(".guide-learn-sources .recipe-source-line");
  expect(line.text()).toBe("Sold by Ghok'kah in Dustwallow Marsh (35.2, 30.8)");
  expect(line.attributes("data-map-zone")).toBe("Dustwallow Marsh");
  expect(line.attributes("tabindex")).toBe("0");
  expect(view.findAll(".guide-step-title > span").length).toBe(3);
});

test("a source said in words, such as any trainer, shows as plain text", function anyTrainer() {
  const view = learnStep(trainerRow({ text: "Any Tailoring trainer", lines: [] }));
  expect(view.find(".guide-learn-sources .summary-value").text()).toBe("Any Tailoring trainer");
  expect(view.find(".guide-learn-sources a").exists()).toBe(false);
});

test("a row with nothing to pay and no known source shows neither a price nor a source line", function freeAndUnplaced() {
  const row = trainerRow(null);
  row.cost = 0;
  const view = learnStep(row);
  expect(view.find(".guide-step-cost").exists()).toBe(false);
  expect(view.find(".guide-learn-sources").exists()).toBe(false);
  expect(view.find(".guide-step-title").text()).toBe("LearnSilk Headband, Formal White Shirt");
});

test("ticking the box reports it, and a ticked row is greyed out with its box checked", async function ticks() {
  const open = learnStep(trainerRow(ONE_TRAINER));
  const box = open.find<HTMLInputElement>("input[type=checkbox]");
  expect(box.element.checked).toBe(false);
  await box.trigger("change");
  expect(open.emitted("toggle")).toEqual([[]]);
  const learned = trainerRow(ONE_TRAINER);
  learned.done = true;
  const done = learnStep(learned);
  expect(done.find("li").classes()).toContain("guide-step-done");
  expect(done.find<HTMLInputElement>("input[type=checkbox]").element.checked).toBe(true);
});
