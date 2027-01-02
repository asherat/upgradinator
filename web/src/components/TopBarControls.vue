<script setup lang="ts">
import { computed } from "vue";
import "../legacy.ts";
import { openSettings } from "../ui/settings.ts";
import { connectFolder, isReading, refreshFolderData } from "../ui/folder-actions.ts";
import { selectCharacter, topBarControlsView } from "../ui/top-bar.ts";

const view = computed(function controlsView() {
  return topBarControlsView();
});

function characterChosen(event: Event): void {
  selectCharacter((event.target as HTMLSelectElement).value);
}
</script>

<template>
  <select id="character-select" aria-label="Character" :hidden="view.hasNoCharacters" :value="view.selectedSlug" @change="characterChosen">
    <option v-for="option in view.options" :key="option.slug" :value="option.slug">{{ option.name }}</option>
  </select>
  <button v-if="view.needsFolder" id="connect-button" type="button" class="primary" @click="connectFolder">Connect WoW folder</button>
  <button v-else id="refresh-button" type="button" class="primary" :aria-disabled="isReading || undefined" @click="refreshFolderData">Refresh</button>
  <button id="settings-button" type="button" @click="openSettings">Settings</button>
</template>
