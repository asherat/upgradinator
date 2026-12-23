import { afterEach, expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import SettingsDialog from "../../web/src/components/SettingsDialog.vue";
import { settingsLoad } from "../../web/src/ui/settings.ts";

const STUBS = { SettingsCharacters: true, SettingsFolder: true };

afterEach(function forgetLoad() {
  settingsLoad.canUndo = false;
});

test("Backup offers Undo only after a settings file was loaded", async function showsUndoAfterLoad() {
  const dialog = mount(SettingsDialog, { global: { stubs: STUBS } });
  expect(dialog.find("#settings-load-undo").exists()).toBe(false);
  settingsLoad.canUndo = true;
  await dialog.vm.$nextTick();
  expect(dialog.find("#settings-load-undo").text()).toBe("Settings loaded. Undo");
  expect(dialog.find("#settings-load-undo button").attributes("type")).toBe("button");
});
