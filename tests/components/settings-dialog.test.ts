import { afterEach, expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import SettingsDialog from "../../web/src/components/SettingsDialog.vue";
import { closeSettings, importSettings } from "../../web/src/ui/settings.ts";

const STUBS = { SettingsCharacters: true, SettingsFolder: true };

afterEach(function forgetLoad() {
  closeSettings();
  document.body.replaceChildren();
});

test("Backup offers Undo only after a settings file was loaded", async function showsUndoAfterLoad() {
  const statusLine = document.createElement("div");
  statusLine.id = "status-line";
  document.body.append(statusLine);
  const dialog = mount(SettingsDialog, { global: { stubs: STUBS } });
  expect(dialog.find("#settings-load-undo").exists()).toBe(false);
  await importSettings(new File([JSON.stringify({ characters: [], selectedCharacterSlug: null, lookaheadLevels: 3 })], "upgradinator-settings.json"));
  await dialog.vm.$nextTick();
  expect(dialog.find("#settings-load-undo").text()).toBe("Settings loaded. Undo");
  expect(dialog.find("#settings-load-undo button").attributes("type")).toBe("button");
});
