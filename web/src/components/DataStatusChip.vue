<script setup lang="ts">
import { computed } from "vue";
import { dataStatusView } from "../ui/missing-data.ts";

const status = computed(function statusView() {
  return dataStatusView();
});
</script>

<template>
  <p v-if="status.isChip" class="page-data-status"><span class="data-chip">{{ status.text }}</span></p>
  <p v-else-if="status.text" class="muted page-data-status">{{ status.text }}</p>
</template>
