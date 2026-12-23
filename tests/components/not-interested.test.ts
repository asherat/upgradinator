import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { reactive } from "vue";
import type { Item } from "../../web/src/types.ts";

interface Entry {
  key: string;
  label: string;
  item: Item | null;
  restore: () => void;
}

const calls = vi.hoisted(function sharedCalls() {
  const restored: string[] = [];
  return { restored: restored };
});

const shown: { entries: Entry[] } = reactive({ entries: [] });

vi.mock("../../web/src/ui/not-interested.ts", function notInterestedMock() {
  return {
    notInterestedView: function view() {
      return { entries: shown.entries, hasEntries: shown.entries.length > 0 };
    }
  };
});

const NotInterested = (await import("../../web/src/components/NotInterested.vue")).default;

const STUBS = {
  ItemIcon: { props: ["item", "size"], template: "<i class=\"icon\" :data-size=\"size\">{{ item.id }}</i>" },
  WowheadLink: { props: ["item"], template: "<a class=\"item-link\">{{ item.name }}</a>" }
};

function itemFixture(id: number, name: string): Item {
  return { id: id, name: name, quality: "RARE", slot: "", itemSubclass: "", stats: {}, effects: [] };
}

function dungeonEntry(name: string): Entry {
  return { key: "dungeon-" + name, label: name + " (dungeon)", item: null, restore: function bringBackDungeon() { calls.restored.push("dungeon " + name); } };
}

function itemEntry(id: number, item: Item | null): Entry {
  return { key: "item-" + id, label: "Item " + id, item: item, restore: function bringBackItem() { calls.restored.push("item " + id); } };
}

beforeEach(function resetCalls() {
  calls.restored.length = 0;
  shown.entries = [];
});

function hiddenList() {
  return mount(NotInterested, { global: { stubs: STUBS } });
}

test("with nothing hidden or skipped there is no list and no heading", function nothingHidden() {
  const view = hiddenList();
  expect(view.find(".hidden-items").exists()).toBe(false);
  expect(view.find("h3").exists()).toBe(false);
  expect(view.find("button").exists()).toBe(false);
  expect(view.text()).toBe("");
});

test("skipped dungeons are named as dungeons and hidden items show their icon and a link", function listsEntries() {
  shown.entries = [dungeonEntry("Zul'Farrak"), itemEntry(7001, itemFixture(7001, "Taran Icebreaker"))];
  const view = hiddenList();
  expect(view.find(".hidden-items h3").text()).toBe("Not interested");
  const rows = view.findAll("li.hidden-item");
  expect(rows.length).toBe(2);
  expect(rows[0].find("span").text()).toBe("Zul'Farrak (dungeon)");
  expect(rows[0].find(".icon").exists()).toBe(false);
  expect(rows[0].find(".item-link").exists()).toBe(false);
  expect(rows[1].find(".icon").text()).toBe("7001");
  expect(rows[1].find(".icon").attributes("data-size")).toBe("icon-small");
  expect(rows[1].find(".item-link").text()).toBe("Taran Icebreaker");
  expect(rows[1].find("span").exists()).toBe(false);
});

test("a hidden item the item list no longer has shows its number", function unknownItem() {
  shown.entries = [itemEntry(99999, null)];
  const row = hiddenList().find("li.hidden-item");
  expect(row.find("span").text()).toBe("Item 99999");
  expect(row.find(".icon").exists()).toBe(false);
});

test("each row's Bring back restores only that dungeon or item", async function bringsBack() {
  shown.entries = [dungeonEntry("Zul'Farrak"), dungeonEntry("Maraudon"), itemEntry(7001, itemFixture(7001, "Taran Icebreaker")), itemEntry(99999, null)];
  const view = hiddenList();
  const buttons = view.findAll("li.hidden-item button");
  expect(buttons.map(function textOf(button) { return button.text(); })).toEqual(["Bring back", "Bring back", "Bring back", "Bring back"]);
  expect(buttons[0].classes()).toContain("link");
  expect(buttons[0].attributes("type")).toBe("button");
  await buttons[1].trigger("click");
  expect(calls.restored).toEqual(["dungeon Maraudon"]);
  await buttons[2].trigger("click");
  await buttons[3].trigger("click");
  await buttons[0].trigger("click");
  expect(calls.restored).toEqual(["dungeon Maraudon", "item 7001", "item 99999", "dungeon Zul'Farrak"]);
});

test("the list goes away once the last entry is brought back, and comes back with a new one", async function followsEntries() {
  shown.entries = [dungeonEntry("Zul'Farrak")];
  const view = hiddenList();
  expect(view.findAll("li.hidden-item").length).toBe(1);
  shown.entries = [];
  await view.vm.$nextTick();
  expect(view.find(".hidden-items").exists()).toBe(false);
  shown.entries = [itemEntry(7001, itemFixture(7001, "Taran Icebreaker"))];
  await view.vm.$nextTick();
  expect(view.find("li.hidden-item .item-link").text()).toBe("Taran Icebreaker");
});
