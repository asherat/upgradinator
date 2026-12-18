import { expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";

const shown = { options: [{ key: "Normal|Horde", label: "Normal · Horde" }, { key: "PvP|Alliance", label: "PvP · Alliance" }], selected: "Normal|Horde", hidesScope: true, isConnected: true };
const clicks: string[] = [];
const scopeChoices: boolean[] = [];

vi.mock("../../web/src/ui/folder-controls.ts", function folderControlsMock() {
  return {
    folderTopControlsView: function view(choosesScope: boolean) {
      scopeChoices.push(choosesScope);
      return shown;
    },
    chooseScope: function choose() {
      clicks.push("scope");
    }
  };
});

vi.mock("../../web/src/ui/folder-actions.ts", async function folderActionsMock() {
  const { ref } = await import("vue");
  return {
    isReading: ref(false),
    connectFolder: function connect() {
      clicks.push("connect");
    },
    refreshFolderData: function refresh() {
      clicks.push("refresh");
    }
  };
});

vi.mock("../../web/src/ui/settings.ts", function settingsMock() {
  return {
    openSettings: function open() {
      clicks.push("settings");
    }
  };
});

const FolderTopControls = (await import("../../web/src/components/FolderTopControls.vue")).default;

test("the ruleset and faction choice shows only when the page offers it", function scopeChoice() {
  scopeChoices.length = 0;
  shown.hidesScope = true;
  const professions = mount(FolderTopControls, { props: { choosesScope: false } });
  expect(scopeChoices).toEqual([false]);
  expect(professions.find("#scope-select").attributes("hidden")).toBeDefined();
  shown.hidesScope = false;
  const crafting = mount(FolderTopControls, { props: { choosesScope: true } });
  expect(scopeChoices).toEqual([false, true]);
  expect(crafting.find("#scope-select").attributes("hidden")).toBeUndefined();
});

test("the tool pages' top bar opens the same Settings as the gear page, connected or not", async function settingsButton() {
  shown.isConnected = true;
  let wrapper = mount(FolderTopControls, { props: { choosesScope: true } });
  clicks.length = 0;
  await wrapper.find("#settings-button").trigger("click");
  expect(clicks).toEqual(["settings"]);
  shown.isConnected = false;
  wrapper = mount(FolderTopControls, { props: { choosesScope: true } });
  expect(wrapper.find("#crafting-connect-button").exists()).toBe(true);
  expect(wrapper.find("#settings-button").text()).toBe("Settings");
});
