import { expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";

interface ShownList {
  character: object;
  snapshot: object;
  entries: { key: string; anchor: string; slotDefinition: object; candidate: object }[];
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

function entry(slotKey: string) {
  return { key: slotKey, anchor: "upgrade-" + slotKey, slotDefinition: {}, candidate: {} };
}

function listOf(fields: Partial<ShownList>): ShownList {
  return Object.assign({ character: {}, snapshot: {}, entries: [entry("HEAD"), entry("BACK")], isEmpty: false, needsMailing: false }, fields);
}

function mountList(view: ShownList | null) {
  shown.view = view;
  return mount(BuyList, { global: { stubs: STUBS } });
}

test("the list names its columns and has a row per slot the character pane can jump to", function rows() {
  const list = mountList(listOf({}));
  expect(list.findAll(".buy-header span").map(function textOf(cell) { return cell.text(); })).toEqual(["Item and enchant", "Wear", "Cost", "Gain"]);
  expect(list.findAll("ol.buy-rows > .row").map(function anchorOf(row) { return row.attributes("id"); })).toEqual(["upgrade-HEAD", "upgrade-BACK"]);
  expect(list.find(".buy-empty").exists()).toBe(false);
});

test("the mailing note shows only when another character of yours makes an enchant", function mailNote() {
  expect(mountList(listOf({})).find(".buy-mail-note").exists()).toBe(false);
  expect(mountList(listOf({ needsMailing: true })).find(".buy-mail-note").text()).toBe("Enchant before you wear it: once worn, an item can't be mailed.");
});

test("with nothing to buy the list says so, without the column names", function emptyList() {
  const list = mountList(listOf({ entries: [], isEmpty: true }));
  expect(list.find(".buy-empty").text()).toBe("Nothing better within reach right now.");
  expect(list.find(".buy-header").exists()).toBe(false);
  expect(list.find("ol").exists()).toBe(false);
  expect(mountList(listOf({ entries: [] })).find(".buy-empty").exists()).toBe(false);
  expect(mountList(null).find("#buy-list").exists()).toBe(false);
});
