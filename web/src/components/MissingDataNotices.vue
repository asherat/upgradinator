<script setup lang="ts">
import { computed } from "vue";
import { missingDataNotices, toolPageNotices } from "../ui/missing-data.ts";
import AppIcon from "./AppIcon.vue";

const props = defineProps<{ needsCharacter?: boolean }>();

const notices = computed(function noticesView() {
  if (props.needsCharacter) {
    return toolPageNotices();
  }
  return missingDataNotices();
});
</script>

<template>
  <p v-for="notice in notices" :key="notice.key" :class="notice.className" role="status"><AppIcon :name="notice.icon" /><strong>{{ notice.title }}</strong>{{ notice.text }}<a v-if="notice.linkUrl" :href="notice.linkUrl" :target="notice.linkTarget" rel="noopener">{{ notice.linkLabel }}</a>{{ notice.after }}</p>
</template>
