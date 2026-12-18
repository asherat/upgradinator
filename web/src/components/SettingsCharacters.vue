<script setup lang="ts">
import { computed } from "vue";
import "../legacy.ts";
import { characterRows, removal, removeCharacter, undoRemoval } from "../ui/settings.ts";
import AppIcon from "./AppIcon.vue";

const rows = computed(function rowsView() {
  return characterRows();
});
</script>

<template>
  <div id="character-list" class="character-list">
    <div v-for="row in rows" :key="row.slug" class="character-row">
      <span class="character-row-text"><span class="character-row-name" :class="row.nameClass">{{ row.name }}</span><span class="muted">{{ row.summary }}</span></span>
      <span class="character-saved" :class="{ 'is-stale': row.isStale }">{{ row.saved }}</span>
      <button type="button" class="link character-remove" @click="removeCharacter(row.slug)"><AppIcon name="remove" />Remove</button>
    </div>
  </div>
  <p v-if="removal.name" class="character-removed">{{ removal.name + " removed: it's left out of every page until you log in with it again." }} <button type="button" class="link" @click="undoRemoval">Undo</button></p>
  <p class="muted">Characters appear here once you've played them with the Upgradinator addon.<template v-if="!removal.name"> A removed character comes back the next time the addon saves it.</template></p>
</template>
