<script setup lang="ts">
import { computed } from "vue";
import { undoLastHide, undoNoticeView } from "../ui/not-interested.ts";

const notice = computed(function undoView() {
  return undoNoticeView();
});
</script>

<template>
  <p v-if="notice !== null" class="undo-notice" role="status">
    {{ notice }}
    <button type="button" class="link" @click="undoLastHide">Undo</button>
  </p>
</template>
