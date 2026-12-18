<script setup lang="ts">
import { computed } from "vue";
import { dataStatusView } from "../ui/missing-data.ts";

const status = computed(function statusView() {
  return dataStatusView();
});
</script>

<template>
  <p v-if="status.isProblem" class="muted page-data-status">{{ status.text }}</p>
  <p v-else class="page-data-status"><span class="data-chip" :title="status.title" tabindex="0">{{ status.text }}</span></p>
</template>
