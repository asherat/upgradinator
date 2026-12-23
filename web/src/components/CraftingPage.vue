<script setup lang="ts">
import { computed } from "vue";
import "../legacy.ts";
import { craftingPageView, shareMaterials } from "../ui/crafting-page.ts";
import CraftingItemSearch from "./CraftingItemSearch.vue";
import FolderPermissionNotice from "./FolderPermissionNotice.vue";
import MissingDataNotices from "./MissingDataNotices.vue";
import DataStatusChip from "./DataStatusChip.vue";
import CraftingEntry from "./CraftingEntry.vue";
import CraftingSummary from "./CraftingSummary.vue";
import ClassIcon from "./ClassIcon.vue";

const view = computed(function pageView() {
  return craftingPageView();
});

function sharingToggled(event: Event): void {
  shareMaterials((event.target as HTMLInputElement).checked);
}

</script>

<template>
  <header class="page-heading">
    <h1>Crafting</h1>
    <p v-if="view.crafter" id="crafting-crafter" class="muted">{{ "Crafter: " }}<ClassIcon :url="view.crafter.iconUrl" /><span :class="view.crafter.nameClass">{{ view.crafter.name }}</span></p>
    <DataStatusChip id="crafting-data-status" />
  </header>
  <FolderPermissionNotice />
  <MissingDataNotices needs-character />

  <section class="crafting-add">
    <label for="crafting-search">Add something to craft</label>
    <CraftingItemSearch />
  </section>

  <section class="crafting-layout">
    <div class="crafting-list-column">
      <h2>Your crafting list</h2>
      <div id="crafting-empty" class="panel muted" :hidden="view.hasPlans">Nothing here yet. Add an item above, or pick crafted upgrades on the gear page and press "Craft all" in your gear plan.</div>
      <template v-if="view.hasBought">
        <h3 class="crafting-group-title">No crafting needed: buy it or use what you have</h3>
        <ol class="crafting-list">
          <CraftingEntry v-for="row in view.boughtRows" :key="row.key" :plan="row.plan" :index="row.index" :move-up="null" :move-down="null" />
        </ol>
      </template>
      <template v-if="view.hasCrafted">
        <h3 v-if="view.hasBought" class="crafting-group-title">To craft</h3>
        <label class="checkbox-line crafting-share"><input type="checkbox" :checked="view.isShared" :disabled="view.isLocked" @change="sharingToggled"> Use my materials in list order: the first craft takes them, the next ones get what's left. Reorder with ↑ ↓.</label>
        <ol id="crafting-list" class="crafting-list">
          <CraftingEntry v-for="row in view.craftedRows" :key="row.key" :plan="row.plan" :index="row.index" :move-up="row.moveUp" :move-down="row.moveDown" />
        </ol>
      </template>
    </div>
    <CraftingSummary :totals="view.totals" :learning="view.learning" />
  </section>
</template>
