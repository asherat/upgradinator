<script setup lang="ts">
import { computed } from "vue";
import "../legacy.ts";
import { priorityListView } from "../ui/upgrade-rows.ts";
import PriorityEntry from "./PriorityEntry.vue";

const view = computed(function upgradeView() {
  return priorityListView();
});
</script>

<template>
  <template v-if="view">
    <PriorityEntry v-for="entry in view.entries" :key="entry.key" :options="entry.options" :character="view.character" :snapshot="view.snapshot" />
    <li v-if="view.entries.length === 0" class="priority-empty muted">Nothing better within reach right now.</li>
  </template>
</template>
