<script setup lang="ts">
import { computed } from "vue";
import type { GuideZone } from "../types.ts";
import { pickZone } from "../ui/route-actions.ts";
import { zoneChoiceView } from "../ui/route-views.ts";
import TierBadge from "./TierBadge.vue";

const props = defineProps<{ zone: GuideZone; label: string }>();

const view = computed(function choiceView() {
  return zoneChoiceView(props.zone);
});

function choose(): void {
  pickZone(props.zone.name);
}
</script>

<template>
  <button type="button" :class="view.classes" v-bind="view.mapAttributes" @click="choose">
    <TierBadge v-if="zone.tier" :tier="zone.tier" />
    <span class="zone-choice-name">{{ zone.name }}</span>
    <span class="zone-range">{{ label }}</span>
  </button>
</template>
