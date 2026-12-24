<script setup lang="ts">
import { computed } from "vue";
import "../legacy.ts";
import ProgramFilesHint from "./ProgramFilesHint.vue";
import { settingsFolderView } from "../ui/settings.ts";
import { disconnectFolder, pickFolderAndRead } from "../ui/folder-actions.ts";

const view = computed(function folderView() {
  return settingsFolderView();
});
</script>

<template>
  <p class="muted">Pick your <code>World of Warcraft</code> or <code>_forever_</code> folder. The planner only reads it and never uploads it.</p>
  <p id="wow-folder-status" class="folder-status">{{ view.status }}</p>
  <ul v-if="view.sources.length > 0" class="source-checklist">
    <li v-for="status in view.sources" :id="status.key" :key="status.key" :class="status.className">{{ status.text }}</li>
  </ul>
  <div class="inline-fields">
    <button id="wow-folder-connect-button" type="button" @click="pickFolderAndRead">Connect WoW folder</button>
    <button v-if="view.canDisconnect" id="wow-folder-disconnect-button" type="button" class="link" @click="disconnectFolder">Disconnect</button>
  </div>
  <ProgramFilesHint />
</template>
