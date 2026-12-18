import { expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import ProfessionGuidePrepStep from "../../web/src/components/ProfessionGuidePrepStep.vue";
import type { MaterialTreeRow, PrepRow } from "../../web/src/ui/profession-step-rows.ts";

function prepRow(done: boolean, materialTree: MaterialTreeRow[]): PrepRow {
  return {
    key: "prep", itemId: 2996, range: "70 → 72", crafts: "2×", bar: { background: "", title: "", name: "", ranges: [], sureText: "" }, reagents: "4× Linen Cloth", keep: "Keep 2 for Linen Shirt",
    materialTree: materialTree, done: done, tick: { step: 0, itemId: 2996, recipeId: 5, count: 2 }
  };
}

function prepStep(prep: PrepRow) {
  return mount(ProfessionGuidePrepStep, { props: { prep: prep }, global: { stubs: { ProfessionGuideSkillBar: true, CraftingItemLabel: true, ProfessionGuideMaterialTree: true } } });
}

test("a part to craft first shows its reagents until it has a material tree, and greys out once ticked", async function showsPrepStep() {
  const open = prepStep(prepRow(false, []));
  expect(open.find("li").classes()).toEqual(["guide-step", "panel"]);
  expect(open.find(".guide-step-reagents").text()).toBe("4× Linen Cloth");
  expect(open.find("profession-guide-material-tree-stub").exists()).toBe(false);
  await open.find("input[type=checkbox]").trigger("change");
  expect(open.emitted("toggle")).toEqual([[]]);
  const tree: MaterialTreeRow = { key: "2589", itemId: 2589, count: "0 / 4 ×", status: "", fixedSource: "", options: [], owners: { title: "", titleClass: "", subtitle: "", lines: [] }, children: [], hasChildren: false };
  const done = prepStep(prepRow(true, [tree]));
  expect(done.find("li").classes()).toContain("guide-step-done");
  expect(done.find("profession-guide-material-tree-stub").exists()).toBe(true);
  expect(done.find(".guide-step-reagents").exists()).toBe(false);
});
