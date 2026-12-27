import { expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";

interface ShownList {
  character: object;
  snapshot: object;
  levels: { level: number; title: string; entries: { key: string; anchor: string | undefined; slotDefinition: object; candidate: object }[] }[];
  isEmpty: boolean;
  needsMailing: boolean;
}

const shown: { view: ShownList | null } = { view: null };

vi.mock("../../web/src/ui/buy-list.ts", function buyListMock() {
  return {
    buyListView: function view() {
      return shown.view;
    }
  };
});

const BuyList = (await import("../../web/src/components/BuyList.vue")).default;

const STUBS = { BuyRow: { template: "<li class=\"row\"></li>" } };

function entry(slotKey: string, level: number, anchor?: string) {
  return { key: slotKey + ":" + level, anchor: anchor, slotDefinition: {}, candidate: {} };
}

const LEVELS = [
  { level: 20, title: "Now", entries: [entry("HEAD", 20, "upgrade-HEAD"), entry("BACK", 20, "upgrade-BACK")] },
  { level: 23, title: "Wait for level 23", entries: [entry("HEAD", 23)] }
];

function listOf(fields: Partial<ShownList>): ShownList {
  return Object.assign({ character: {}, snapshot: {}, levels: LEVELS, isEmpty: false, needsMailing: false }, fields);
}

function mountList(view: ShownList | null) {
  shown.view = view;
  return mount(BuyList, { global: { stubs: STUBS } });
}

test("the list names its columns once and has its rows under the level to wear them from", function rows() {
  const list = mountList(listOf({}));
  expect(list.findAll(".buy-header")).toHaveLength(1);
  expect(list.findAll(".buy-header span").map(function textOf(cell) { return cell.text(); })).toEqual(["Item and enchant", "Wear", "Cost", "Gain"]);
  const groups = list.findAll("section.buy-level").map(function groupOf(group) {
    return [group.find("h3").text(), group.findAll("ol.buy-rows > .row").map(function anchorOf(row) { return row.attributes("id"); })];
  });
  expect(groups).toEqual([["Now", ["upgrade-HEAD", "upgrade-BACK"]], ["Wait for level 23", [undefined]]]);
  expect(list.find(".buy-empty").exists()).toBe(false);
});

test("the mailing note shows only when another character of yours makes an enchant", function mailNote() {
  expect(mountList(listOf({})).find(".buy-mail-note").exists()).toBe(false);
  expect(mountList(listOf({ needsMailing: true })).find(".buy-mail-note").text()).toBe("Enchant before you wear it: once worn, an item can't be mailed.");
});

test("with nothing to buy the list says so, without the column names", function emptyList() {
  const list = mountList(listOf({ levels: [], isEmpty: true }));
  expect(list.find(".buy-empty").text()).toBe("Nothing better within reach right now.");
  expect(list.find(".buy-header").exists()).toBe(false);
  expect(list.find("ol").exists()).toBe(false);
  expect(mountList(listOf({ levels: [] })).find(".buy-empty").exists()).toBe(false);
  expect(mountList(null).find("#buy-list").exists()).toBe(false);
});
