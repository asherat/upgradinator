import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { reactive } from "vue";

const calls = vi.hoisted(function sharedCalls() {
  const removed: string[] = [];
  return { removed: removed, undone: 0 };
});

const removal = reactive({ slug: "", name: "" });

vi.mock("../../web/src/ui/settings.ts", function settingsMock() {
  return {
    characterRows: function rows() {
      return [
        { slug: "mira-stonebrook", name: "Mira Stonebrook", nameClass: "class-name-druid", summary: "Level 45 Druid · Feral", saved: "saved 3 Dec, 14:02", isStale: false },
        { slug: "doran-kettleby", name: "Doran Kettleby", nameClass: "class-name-warrior", summary: "Level 12 Warrior · Arms", saved: "saved 2 Oct, 09:15", isStale: true }
      ];
    },
    removal: removal,
    removeCharacter: function remove(slug: string) { calls.removed.push(slug); },
    undoRemoval: function undo() { calls.undone += 1; },
    settingsForm: reactive({ tab: "characters" })
  };
});

const SettingsCharacters = (await import("../../web/src/components/SettingsCharacters.vue")).default;

beforeEach(function resetCalls() {
  calls.removed.length = 0;
  calls.undone = 0;
  removal.slug = "";
  removal.name = "";
});

function characters() {
  return mount(SettingsCharacters, { global: { stubs: { AppIcon: true } } });
}

test("each character shows its class colour, when the addon last saved it, and a Remove button", async function rows() {
  const view = characters();
  const names = view.findAll(".character-row-name");
  expect(names.map(function textOf(name) { return name.text(); })).toEqual(["Mira Stonebrook", "Doran Kettleby"]);
  expect(names[0].classes()).toContain("class-name-druid");
  const saved = view.findAll(".character-saved");
  expect(saved[0].text()).toBe("saved 3 Dec, 14:02");
  expect(saved[0].classes()).not.toContain("is-stale");
  expect(saved[1].classes()).toContain("is-stale");
  await view.findAll(".character-remove")[1].trigger("click");
  expect(calls.removed).toEqual(["doran-kettleby"]);
});

test("after a removal an Undo line names the character", async function undo() {
  const view = characters();
  expect(view.find(".character-removed").exists()).toBe(false);
  removal.slug = "doran-kettleby";
  removal.name = "Doran Kettleby";
  await view.vm.$nextTick();
  expect(view.find(".character-removed").text()).toContain("Doran Kettleby removed: it's left out of every page until you log in with it again.");
  await view.find(".character-removed button").trigger("click");
  expect(calls.undone).toBe(1);
});

test("the removal note replaces the line about removed characters coming back", async function noteOnce() {
  const view = characters();
  expect(view.text()).toContain("A removed character comes back the next time the addon saves it.");
  removal.slug = "doran-kettleby";
  removal.name = "Doran Kettleby";
  await view.vm.$nextTick();
  expect(view.text()).not.toContain("A removed character comes back the next time the addon saves it.");
  expect(view.text()).toContain("Characters appear here once you've played them with the Upgradinator addon.");
});
