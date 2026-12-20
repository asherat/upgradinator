<script setup lang="ts">
import { computed } from "vue";
import "../legacy.ts";
import type { Snapshot } from "../types.ts";
import { questStepsView } from "../ui/quest-steps.ts";
import QuestPlace from "./QuestPlace.vue";
import { state } from "../state.ts";

const props = defineProps<{ questId: number; questName: string; snapshot: Snapshot }>();

const view = computed(function stepsView() {
  return questStepsView(state.questie, props.questId, props.questName, props.snapshot);
});
</script>

<template>
  <div class="quest-step">Quest: <a class="wowhead-link" :href="view.title.url" target="_blank" rel="noopener">{{ view.title.name }}</a><span class="muted">{{ view.title.level }}</span></div>
  <QuestPlace v-if="view.nextStep" :place="view.nextStep.step.starter" />
  <div v-if="view.isChainDone" class="quest-done">Done: you completed the whole chain.</div>
  <template v-else>
    <div v-if="view.progress" class="muted">{{ view.progress }}</div>
    <template v-for="shown in view.otherSteps" :key="shown.step.id">
      <div class="quest-step">Also open: <a class="wowhead-link" :href="shown.url" target="_blank" rel="noopener">{{ shown.step.name }}</a>{{ shown.level }}</div>
      <QuestPlace :place="shown.step.starter" />
    </template>
    <div v-if="view.moreText" class="muted">{{ view.moreText }}</div>
  </template>
</template>
