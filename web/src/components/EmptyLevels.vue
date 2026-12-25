<script setup lang="ts">
import { computed } from "vue";
import type { RouteLeg, Snapshot } from "../types.ts";
import { fillLevels, startEarlier } from "../ui/route-actions.ts";
import { emptyLevelsView } from "../ui/route-views.ts";
import type { ZoneFiller } from "../ui/route-views.ts";
import TierBadge from "./TierBadge.vue";

const props = defineProps<{ leg: RouteLeg; index: number; nextZone: string; snapshot: Snapshot; dungeons: boolean }>();

const view = computed(function emptyView() {
  return emptyLevelsView(props.leg, props.nextZone, props.snapshot.factionType, props.dungeons, props.snapshot.raceId);
});

function fillWithZone(filler: ZoneFiller): void {
  fillLevels(props.index, filler.zone.name);
}

function startNextEarlier(): void {
  startEarlier(props.index);
}
</script>

<template>
  <li class="route-gap">
    <p>{{ view.question }}</p>
    <button v-for="filler in view.fillers" :key="filler.zone.name" type="button" :class="filler.classes" @click="fillWithZone(filler)">
      <TierBadge :tier="filler.zone.tier" />{{ filler.text }}
    </button>
    <button type="button" class="route-gap-option" @click="startNextEarlier">{{ view.startEarlyText }}</button>
  </li>
</template>
