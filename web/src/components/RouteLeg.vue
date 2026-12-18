<script setup lang="ts">
import { computed } from "vue";
import { MAX_CHARACTER_LEVEL } from "../route.ts";
import type { RouteLeg, Snapshot } from "../types.ts";
import { changeLegEnd, removeZone } from "../ui/route-actions.ts";
import { routeLegView } from "../ui/route-views.ts";
import TierBadge from "./TierBadge.vue";

const props = defineProps<{ leg: RouteLeg; index: number; snapshot: Snapshot }>();

const view = computed(function legView() {
  return routeLegView(props.leg, props.index, props.snapshot);
});

function remove(): void {
  removeZone(props.index);
}

function changeEnd(event: Event): void {
  changeLegEnd(props.index, (event.target as HTMLInputElement).value);
}
</script>

<template>
  <li :class="view.classes">
    <div class="route-leg-header">
      <TierBadge v-if="view.tier" :tier="view.tier" />
      <span :class="view.zoneClasses" v-bind="view.mapAttributes" :tabindex="view.tabIndex">{{ leg.zone }}</span>
      <button type="button" class="link route-remove" @click="remove">Remove</button>
    </div>
    <div class="route-leg-levels">
      Level {{ leg.fromLevel }} to
      <input :id="view.inputId" class="route-end" type="number" :min="view.lowestEnd" :max="MAX_CHARACTER_LEVEL" :value="leg.toLevel" :aria-label="view.endLabel" @change="changeEnd">
      <span v-for="warning in view.warnings" :key="warning" class="route-warning">{{ warning }}</span>
    </div>
    <div v-if="view.questsText" class="route-leg-quests muted">{{ view.questsText }}</div>
  </li>
</template>
