<script setup lang="ts">
import { computed } from "vue";
import "../legacy.ts";
import { buyListView } from "../ui/buy-list.ts";
import BuyRow from "./BuyRow.vue";

const view = computed(function listView() {
  return buyListView();
});
</script>

<template>
  <div v-if="view" id="buy-list">
    <div v-if="view.levels.length > 0" class="buy-header"><span>Item and enchant</span><span>Wear</span><span>Cost</span><span>Gain</span></div>
    <section v-for="group in view.levels" :key="group.level" class="buy-level">
      <h3>{{ group.title }}</h3>
      <ol class="upgrade-options buy-rows">
        <BuyRow v-for="entry in group.entries" :id="entry.anchor" :key="entry.key" :candidate="entry.candidate" :character="view.character" :snapshot="view.snapshot" :slot-definition="entry.slotDefinition" />
      </ol>
    </section>
    <p v-if="view.isEmpty" class="buy-empty muted">Nothing better within reach right now.</p>
    <p v-if="view.needsMailing" class="buy-mail-note muted">Enchant before you wear it: once worn, an item can't be mailed.</p>
  </div>
</template>
