<script setup lang="ts">
import { computed } from "vue";
import { folderPermissionNotice } from "../ui/missing-data.ts";
import { refreshFolderData } from "../ui/folder-controls.ts";
import AppIcon from "./AppIcon.vue";

const notice = computed(function permissionNotice() {
  return folderPermissionNotice();
});

function allowFolder(): void {
  refreshFolderData();
}
</script>

<template>
  <p v-if="notice" :class="notice.className" role="status"><AppIcon :name="notice.icon" /><strong>{{ notice.title }}</strong>{{ notice.text }}<button type="button" class="link" @click="allowFolder">Allow</button></p>
</template>
