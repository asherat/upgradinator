<script setup lang="ts">
import { computed } from "vue";
import AppIcon from "./AppIcon.vue";
import ProgramFilesHint from "./ProgramFilesHint.vue";
import { ADDON_DOWNLOAD_URL } from "../ui/portrait.ts";
import { QUESTIE_DB_URL } from "../ui/missing-data.ts";
import { checkSetupAgain, connectSetupFolder, setupStepsView } from "../ui/setup-steps.ts";

const view = computed(function stepsView() {
  return setupStepsView();
});

const addonUrl = ADDON_DOWNLOAD_URL;
const questieUrl = QUESTIE_DB_URL;
</script>

<template>
  <ol v-if="view.readsFolders" class="setup-steps">
    <li v-for="step in view.steps" :key="step.key" :class="step.classes">
      <span class="setup-mark"><AppIcon v-if="step.isDone" name="check" /><template v-else>{{ step.number }}</template></span>
      <div class="setup-body">
        <p v-if="step.key === 'folder'" class="setup-title">Connect your WoW folder</p>
        <p v-else-if="step.key === 'addon'" class="setup-title">Install the <a :href="addonUrl" target="_blank" rel="noopener">Upgradinator addon</a> and <a :href="questieUrl" target="_blank" rel="noopener">QuestieDB</a></p>
        <p v-else class="setup-title">Log in a character and type /reload</p>
        <p v-if="step.note" class="setup-note">{{ step.note }}</p>
        <button v-if="step.showsConnect" type="button" @click="connectSetupFolder">Connect WoW folder</button>
        <button v-if="step.showsCheckAgain" type="button" @click="checkSetupAgain">Check again</button>
        <ProgramFilesHint v-if="step.showsConnect" />
      </div>
    </li>
  </ol>
  <p v-else>This browser can't read folders. Use Chrome or Edge.</p>
</template>
