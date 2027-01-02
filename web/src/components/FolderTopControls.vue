<script setup lang="ts">
import { computed } from "vue";
import { chooseScope, folderTopControlsView } from "../ui/folder-controls.ts";
import { connectFolder, isReading, refreshFolderData } from "../ui/folder-actions.ts";
import { openSettings } from "../ui/settings.ts";

const props = defineProps<{ choosesScope: boolean }>();

const view = computed(function controlsView() {
  return folderTopControlsView(props.choosesScope);
});

function scopeChosen(event: Event): void {
  chooseScope((event.target as HTMLSelectElement).value);
}
</script>

<template>
  <select id="scope-select" aria-label="Ruleset and faction" :hidden="view.hidesScope" :value="view.selected" @change="scopeChosen">
    <option v-for="option in view.options" :key="option.key" :value="option.key">{{ option.label }}</option>
  </select>
  <button v-if="view.isConnected" id="crafting-refresh-button" type="button" class="primary" :aria-disabled="isReading || undefined" @click="refreshFolderData">Refresh</button>
  <button v-else id="crafting-connect-button" type="button" class="primary" @click="connectFolder">Connect WoW folder</button>
  <button id="settings-button" type="button" @click="openSettings">Settings</button>
</template>
