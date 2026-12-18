import { expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import RecipeSourceLines from "../../web/src/components/RecipeSourceLines.vue";

test("a vendor or trainer is a visible Wowhead link", function npcLink() {
  const view = mount(RecipeSourceLines, {
    props: { source: { text: "", lines: [{ key: 0, prefix: "Sold by ", npcUrl: "https://www.wowhead.com/forever/npc=3413", npcName: "Sovik", suffix: " in Orgrimmar", coordinates: " (75.5, 25.4)", mapAttributes: {}, classes: "recipe-source-line", tabIndex: undefined }] } }
  });
  const link = view.find("a");
  expect(link.text()).toBe("Sovik");
  expect(link.classes()).toContain("wowhead-link");
  expect(link.attributes("href")).toBe("https://www.wowhead.com/forever/npc=3413");
  expect(view.text()).toBe("Sold by Sovik in Orgrimmar (75.5, 25.4)");
});

test("a line with a map can be reached with the keyboard, so its map shows on focus too", function mapLineFocusable() {
  const view = mount(RecipeSourceLines, {
    props: { source: { text: "", lines: [
      { key: 0, prefix: "Sold by ", npcUrl: "", npcName: "", suffix: "", coordinates: "", mapAttributes: { "data-map-zone": "Orgrimmar" }, classes: "recipe-source-line has-map", tabIndex: 0 },
      { key: 1, prefix: "World drop", npcUrl: "", npcName: "", suffix: "", coordinates: "", mapAttributes: {}, classes: "recipe-source-line", tabIndex: undefined }
    ] } }
  });
  const lines = view.findAll(".recipe-source-line");
  expect(lines[0].attributes("tabindex")).toBe("0");
  expect(lines[0].attributes("data-map-zone")).toBe("Orgrimmar");
  expect(lines[1].attributes("tabindex")).toBeUndefined();
});
