<script setup lang="ts">
import { computed } from "vue";
import "../legacy.ts";
import { characterListView, hideCharacter, showCharacter } from "../ui/settings.ts";
import AppIcon from "./AppIcon.vue";
import SettingsCharacterRow from "./SettingsCharacterRow.vue";

const view = computed(function listView() {
  return characterListView();
});
</script>

<template>
  <div class="character-list">
    <SettingsCharacterRow v-for="row in view.shown" :key="row.slug" :row="row">
      <button v-if="view.canHide" type="button" class="link character-toggle" :aria-label="'Hide ' + row.name" @click="hideCharacter(row.slug)"><AppIcon name="notInterested" />Hide</button>
    </SettingsCharacterRow>
  </div>
  <template v-if="view.hidden.length > 0">
    <h3 class="character-list-title">Hidden</h3>
    <div class="character-list is-hidden">
      <SettingsCharacterRow v-for="row in view.hidden" :key="row.slug" :row="row">
        <button type="button" class="link character-toggle" :aria-label="'Show ' + row.name" @click="showCharacter(row.slug)"><AppIcon name="show" />Show</button>
      </SettingsCharacterRow>
    </div>
  </template>
  <p v-if="view.shown.length + view.hidden.length === 0" class="muted">Characters appear here once you've played them with the Upgradinator addon.</p>
</template>
