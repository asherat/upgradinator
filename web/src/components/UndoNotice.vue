<script setup lang="ts">
import { computed } from "vue";
import { canUndoHide, lastHidden, undoLastHide, undoNoticeText } from "../ui/not-interested.ts";

const notice = computed(function undoText() {
  return undoNoticeText(lastHidden.value);
});

const isShown = computed(function hasUndo() {
  return canUndoHide();
});
</script>

<template>
  <p v-if="isShown" class="undo-notice" role="status">
    {{ notice }}
    <button type="button" class="link" @click="undoLastHide">Undo</button>
  </p>
</template>
