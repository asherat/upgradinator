import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { reactive } from "vue";

const calls = vi.hoisted(function sharedCalls() {
  const hidden: string[] = [];
  const shown: string[] = [];
  return { hidden: hidden, shown: shown };
});

const mira = { slug: "mira-stonebrook", name: "Mira Stonebrook", nameClass: "class-name-druid", summary: "Level 45 Druid · Feral", saved: "saved 3 Dec, 14:02", isStale: false };
const doran = { slug: "doran-kettleby", name: "Doran Kettleby", nameClass: "class-name-warrior", summary: "Level 12 Warrior · Arms", saved: "saved 2 Oct, 09:15", isStale: true };
const nella = { slug: "nella-brightwater", name: "Nella Brightwater", nameClass: "class-name-mage", summary: "Level 8 Mage · Frost", saved: "saved 4 Dec, 10:00", isStale: false };

const list = reactive({ shown: [mira, doran], hidden: [nella], canHide: true });

vi.mock("../../web/src/ui/settings.ts", function settingsMock() {
  return {
    characterListView: function view() { return list; },
    hideCharacter: function hide(slug: string) { calls.hidden.push(slug); },
    showCharacter: function show(slug: string) { calls.shown.push(slug); }
  };
});

const SettingsCharacters = (await import("../../web/src/components/SettingsCharacters.vue")).default;

beforeEach(function resetCalls() {
  calls.hidden.length = 0;
  calls.shown.length = 0;
  Object.assign(list, { shown: [mira, doran], hidden: [nella], canHide: true });
});

function characters() {
  return mount(SettingsCharacters, { global: { stubs: { AppIcon: true } } });
}

test("each character shows its class colour, when the addon last saved it, and a Hide button", async function rows() {
  const view = characters();
  const names = view.findAll(".character-row-name");
  expect(names.map(function textOf(name) { return name.text(); })).toEqual(["Mira Stonebrook", "Doran Kettleby", "Nella Brightwater"]);
  expect(names[0].classes()).toContain("class-name-druid");
  const saved = view.findAll(".character-saved");
  expect(saved[0].text()).toBe("saved 3 Dec, 14:02");
  expect(saved[0].classes()).not.toContain("is-stale");
  expect(saved[1].classes()).toContain("is-stale");
  await view.find("[aria-label='Hide Doran Kettleby']").trigger("click");
  expect(calls.hidden).toEqual(["doran-kettleby"]);
});

test("hidden characters are listed apart, each with a Show button", async function hiddenRows() {
  const view = characters();
  expect(view.find(".character-list-title").text()).toBe("Hidden");
  expect(view.findAll(".character-list.is-hidden .character-row").length).toBe(1);
  await view.find("[aria-label='Show Nella Brightwater']").trigger("click");
  expect(calls.shown).toEqual(["nella-brightwater"]);
});

test("with nobody hidden there is no Hidden list, and the last character shown has no Hide button", function lastOne() {
  Object.assign(list, { shown: [mira], hidden: [], canHide: false });
  const view = characters();
  expect(view.find(".character-list-title").exists()).toBe(false);
  expect(view.findAll(".character-list").length).toBe(1);
  expect(view.find("button").exists()).toBe(false);
});

test("where characters come from is told only while there is none", function emptyListText() {
  expect(characters().text()).not.toContain("Characters appear here");
  Object.assign(list, { shown: [], hidden: [], canHide: false });
  expect(characters().text()).toContain("Characters appear here");
});
