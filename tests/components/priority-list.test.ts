import { expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";

const shown: { view: { entries: { key: string; options: object }[]; isEmpty: boolean; character: object; snapshot: object } | null } = { view: null };

vi.mock("../../web/src/ui/upgrade-rows.ts", function upgradeRowsMock() {
  return {
    priorityListView: function view() {
      return shown.view;
    }
  };
});

const PriorityList = (await import("../../web/src/components/PriorityList.vue")).default;

const STUBS = { PriorityEntry: { template: "<li class=\"entry\"></li>" } };

test("a list with nothing to suggest says so, and a list with upgrades doesn't", function saysWhenEmpty() {
  shown.view = { entries: [], isEmpty: true, character: {}, snapshot: {} };
  const empty = mount(PriorityList, { global: { stubs: STUBS } });
  expect(empty.find(".priority-empty").text()).toBe("Nothing better within reach right now.");
  shown.view = { entries: [{ key: "HEAD", options: {} }], isEmpty: false, character: {}, snapshot: {} };
  const filled = mount(PriorityList, { global: { stubs: STUBS } });
  expect(filled.find(".priority-empty").exists()).toBe(false);
  expect(filled.findAll(".entry").length).toBe(1);
});

test("no character, no line", function nothingWithoutCharacter() {
  shown.view = null;
  expect(mount(PriorityList, { global: { stubs: STUBS } }).find(".priority-empty").exists()).toBe(false);
});
