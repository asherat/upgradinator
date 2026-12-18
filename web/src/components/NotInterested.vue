<script setup lang="ts">
import { computed } from "vue";
import "../legacy.ts";
import { notInterestedView } from "../ui/not-interested.ts";
import ItemIcon from "./ItemIcon.vue";
import WowheadLink from "./WowheadLink.vue";

const view = computed(function hiddenView() {
  return notInterestedView();
});
</script>

<template>
  <div v-if="view.hasEntries" class="hidden-items">
    <h3>Not interested</h3>
    <ul>
      <li v-for="entry in view.entries" :key="entry.key" class="hidden-item">
        <template v-if="entry.item">
          <ItemIcon :item="entry.item" size="icon-small" />
          <WowheadLink :item="entry.item" />
        </template>
        <span v-else>{{ entry.label }}</span>
        <button type="button" class="link" @click="entry.restore">Bring back</button>
      </li>
    </ul>
  </div>
</template>
