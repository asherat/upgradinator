<script setup lang="ts">
import { computed, nextTick } from "vue";
import { canUndoSettingsLoad, closeSettings, exportSettings, importSettings, isSettingsFileRefused, settingsDialogView, settingsForm, settingsTabAfterKey, settingsTabId, showSettingsTab, undoSettingsLoad } from "../ui/settings.ts";
import SettingsCharacters from "./SettingsCharacters.vue";
import SettingsFolder from "./SettingsFolder.vue";

const view = computed(function dialogView() {
  return settingsDialogView(settingsForm.tab);
});

function enterPressed(event: KeyboardEvent): void {
  const target = event.target as HTMLElement;
  if (target.tagName !== "INPUT") {
    return;
  }
  event.preventDefault();
}

async function tabKeyPressed(event: KeyboardEvent): Promise<void> {
  const tabKey = settingsTabAfterKey(settingsForm.tab, event.key);
  if (tabKey === null) {
    return;
  }
  event.preventDefault();
  showSettingsTab(tabKey);
  await nextTick();
  const tab = document.getElementById(settingsTabId(tabKey));
  if (tab !== null) {
    tab.focus();
  }
}

function fileChosen(event: Event): void {
  const input = event.target as HTMLInputElement;
  const files = input.files;
  if (files !== null && files.length > 0) {
    importSettings(files[0]);
  }
  input.value = "";
}
</script>

<template>
  <dialog id="settings-dialog" aria-labelledby="settings-title" @close="closeSettings">
    <form id="settings-form" method="dialog" novalidate @keydown.enter="enterPressed">
      <div class="settings-header">
        <h2 id="settings-title">Settings</h2>
        <button id="settings-save-button" type="submit" class="settings-close" aria-label="Close settings">×</button>
      </div>
      <div class="settings-tabs" role="tablist" aria-label="Settings sections" @keydown="tabKeyPressed">
        <button v-for="tab in view.tabs" :id="tab.id" :key="tab.key" type="button" role="tab" :aria-controls="tab.panel" :aria-selected="tab.selected" :tabindex="tab.tabIndex" :data-settings-tab="tab.key" @click="showSettingsTab(tab.key)">{{ tab.label }}</button>
      </div>

      <div class="settings-panels">
        <section id="settings-panel-characters" role="tabpanel" aria-labelledby="settings-tab-characters" class="settings-panel" :hidden="view.hidden.characters">
          <SettingsCharacters />
        </section>

        <section id="settings-panel-folder" role="tabpanel" aria-labelledby="settings-tab-folder" class="settings-panel" :hidden="view.hidden.folder">
          <SettingsFolder />
        </section>

        <section id="settings-panel-backup" role="tabpanel" aria-labelledby="settings-tab-backup" class="settings-panel" :hidden="view.hidden.backup">
          <p class="muted">Saves your characters' leveling paths, gear plans, profession plans and hidden items to a file.</p>
          <div class="inline-fields">
            <button id="export-button" type="button" @click="exportSettings">Save settings file</button>
            <label class="file-button">Load settings file<input id="import-input" type="file" accept="application/json" @change="fileChosen"></label>
          </div>
          <p v-if="isSettingsFileRefused()" id="settings-load-refused" class="character-removed settings-load-refused" role="alert">That file is not a valid settings file. Nothing was changed.</p>
          <p v-if="canUndoSettingsLoad()" id="settings-load-undo" class="character-removed">Settings loaded. <button type="button" class="link" @click="undoSettingsLoad">Undo</button></p>
        </section>
      </div>
    </form>
  </dialog>
</template>
