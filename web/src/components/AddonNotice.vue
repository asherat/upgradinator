<script setup lang="ts">
import { computed } from "vue";
import { addonNoticeView } from "../ui/addon-notice.ts";

const view = computed(function noticeView() {
  return addonNoticeView();
});
</script>

<template>
  <p v-if="view.update" class="addon-notice" role="status"><strong>Your Upgradinator addon is out of date</strong> {{ view.update.versions }}, so some of your characters' data is missing. Update it in the CurseForge app or <a :href="view.update.downloadUrl" target="_blank" rel="noopener">download it from CurseForge</a>, then /reload in game and press Refresh.</p>
  <p v-if="view.unreadableSave" class="addon-notice" role="status"><strong>One of your Upgradinator saves couldn't be read</strong>, so its characters are as they were last time. /reload in game, then press Refresh.</p>
</template>
