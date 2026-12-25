<script setup lang="ts">
import { computed } from "vue";
import type { PendingGap } from "../route.ts";
import type { RouteLeg, Snapshot } from "../types.ts";
import { cancelGap, closeGap } from "../ui/route-actions.ts";
import { gapResolverView } from "../ui/route-views.ts";
import type { ZoneFiller } from "../ui/route-views.ts";
import TierBadge from "./TierBadge.vue";

const props = defineProps<{ gap: PendingGap; legs: RouteLeg[]; snapshot: Snapshot; dungeons: boolean }>();

const view = computed(function gapView() {
  return gapResolverView(props.gap, props.legs, props.snapshot.factionType, props.dungeons, props.snapshot.raceId);
});

function fillWithZone(filler: ZoneFiller): void {
  closeGap("fill", filler.zone.name);
}

function stay(): void {
  closeGap("stay", undefined);
}

function startEarly(): void {
  closeGap("early", undefined);
}
</script>

<template>
  <div class="route-gap">
    <p>{{ view.question }}</p>
    <button v-if="view.stayText" type="button" class="route-gap-option" @click="stay">{{ view.stayText }}</button>
    <button v-for="filler in view.fillers" :key="filler.zone.name" type="button" :class="filler.classes" @click="fillWithZone(filler)">
      <TierBadge :tier="filler.zone.tier" />{{ filler.text }}
    </button>
    <button type="button" class="route-gap-option" @click="startEarly">{{ view.earlyText }}</button>
    <button type="button" class="link" @click="cancelGap">Cancel</button>
  </div>
</template>
