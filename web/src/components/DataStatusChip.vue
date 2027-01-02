<script setup lang="ts">
import { computed } from "vue";
import { dataStatusView } from "../ui/missing-data.ts";

defineProps<{ chipOnly?: boolean }>();

const status = computed(function statusView() {
  return dataStatusView(Date.now());
});
</script>

<template>
  <p v-if="status.isChip" class="page-data-status"><span class="data-chip" :class="{ 'is-stale': status.isStale }">{{ status.text }}</span></p>
  <p v-else-if="status.text && !chipOnly" class="muted page-data-status">{{ status.text }}</p>
</template>
