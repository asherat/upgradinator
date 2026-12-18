<script setup lang="ts">
import { computed } from "vue";
import type { Character, Snapshot } from "../types.ts";
import type { UpgradeRow } from "../ui/upgrade-rows.ts";
import { priorityEntryView } from "../ui/priority-entry.ts";
import UpgradeOption from "./UpgradeOption.vue";
import WowheadLink from "./WowheadLink.vue";

const props = defineProps<{ options: UpgradeRow; character: Character; snapshot: Snapshot }>();

const view = computed(function entryView() {
  return priorityEntryView(props.options, props.snapshot);
});
</script>

<template>
  <li v-if="view.group" class="priority">
    <h3 class="priority-heading">{{ view.group.label }}</h3>
    <div v-for="part in view.group.parts" :id="part.anchor" :key="part.anchor" class="priority-part">
      <h4 class="priority-part-heading">
        <template v-if="part.equipped">Replace <WowheadLink :item="part.equipped" /></template>
        <template v-else>{{ part.emptyText }}</template>
      </h4>
      <div class="upgrade-options">
        <UpgradeOption v-for="option in part.options" :key="option.key" :kind="option.kind" :candidate="option.candidate" :character="character" :snapshot="snapshot" :slot-definition="part.slotDefinition" />
      </div>
    </div>
  </li>
  <li v-else-if="view.single" :id="view.single.anchor" class="priority">
    <h3 class="priority-heading">
      <span>{{ view.single.slotDefinition.label }}</span>
      <span v-if="view.single.equipped" class="priority-current muted">now <WowheadLink :item="view.single.equipped" /></span>
    </h3>
    <div class="upgrade-options">
      <UpgradeOption v-for="option in view.single.options" :key="option.key" :kind="option.kind" :candidate="option.candidate" :character="character" :snapshot="snapshot" :slot-definition="view.single.slotDefinition" />
    </div>
  </li>
</template>
