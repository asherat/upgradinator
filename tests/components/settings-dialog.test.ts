import { afterEach, expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import SettingsDialog from "../../web/src/components/SettingsDialog.vue";
import { closeSettings, importSettings, settingsForm, settingsTabAfterKey } from "../../web/src/ui/settings.ts";

const STUBS = { SettingsCharacters: true, SettingsFolder: true };

afterEach(function forgetLoad() {
  closeSettings();
  settingsForm.tab = "characters";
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

test("Backup itself says when a file was refused, until a good file is loaded, and an earlier load can still be undone", async function saysRefusedInBackup() {
  const statusLine = document.createElement("div");
  statusLine.id = "status-line";
  document.body.append(statusLine);
  const good = JSON.stringify({ characters: [], selectedCharacterSlug: null, lookaheadLevels: 3 });
  const dialog = mount(SettingsDialog, { global: { stubs: STUBS } });
  expect(dialog.find("#settings-load-refused").exists()).toBe(false);
  await importSettings(new File([good], "upgradinator-settings.json"));
  await importSettings(new File(["not settings"], "notes.txt"));
  await dialog.vm.$nextTick();
  expect(dialog.find("#settings-panel-backup #settings-load-refused").text()).toBe("That file is not a valid settings file. Nothing was changed.");
  expect(dialog.find("#settings-load-undo").exists()).toBe(true);
  await importSettings(new File([good], "upgradinator-settings.json"));
  await dialog.vm.$nextTick();
  expect(dialog.find("#settings-load-refused").exists()).toBe(false);
  await importSettings(new File(["not settings"], "notes.txt"));
  await dialog.find("#settings-dialog").trigger("close");
  expect(dialog.find("#settings-load-refused").exists()).toBe(false);
});

test("the arrow keys, Home and End move between the Settings tabs and take the focus along", async function arrowsMoveTabs() {
  const dialog = mount(SettingsDialog, { attachTo: document.body, global: { stubs: STUBS } });
  await dialog.find("#settings-tab-characters").trigger("keydown", { key: "ArrowRight" });
  await dialog.vm.$nextTick();
  expect(dialog.find("#settings-tab-folder").attributes("aria-selected")).toBe("true");
  expect(document.activeElement?.id).toBe("settings-tab-folder");
  await dialog.find("#settings-tab-folder").trigger("keydown", { key: "End" });
  await dialog.vm.$nextTick();
  expect(dialog.find("#settings-tab-backup").attributes("aria-selected")).toBe("true");
  expect(settingsTabAfterKey("backup", "ArrowRight")).toBe("characters");
  expect(settingsTabAfterKey("characters", "ArrowLeft")).toBe("backup");
  expect(settingsTabAfterKey("folder", "Home")).toBe("characters");
  expect(settingsTabAfterKey("folder", "Enter")).toBe(null);
  dialog.unmount();
});
