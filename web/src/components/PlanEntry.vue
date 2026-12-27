<script setup lang="ts">
import { computed } from "vue";
import type { Snapshot } from "../types.ts";
import { removePick } from "../ui/gear-plan.ts";
import type { PlanEntry } from "../ui/gear-plan.ts";
import { planEntryView } from "../ui/plan-entry.ts";
import ItemIcon from "./ItemIcon.vue";
import MoneyAmount from "./MoneyAmount.vue";
import QuestSteps from "./QuestSteps.vue";
import SourceLine from "./SourceLine.vue";
import WowheadLink from "./WowheadLink.vue";

const props = defineProps<{ entry: PlanEntry; snapshot: Snapshot }>();

const view = computed(function entryView() {
  return planEntryView(props.entry);
});

function remove(): void {
  removePick(props.entry.slotKey, props.entry.item);
}
</script>

<template>
  <li :class="view.classes">
    <div class="plan-entry-header">
      <ItemIcon :item="entry.item" size="icon-small" />
      <span class="plan-entry-name"><WowheadLink :item="entry.item" /><span class="muted">{{ view.slotText }}</span></span>
      <button type="button" class="cart-remove" :aria-label="view.removeLabel" @click="remove">×</button>
    </div>
    <div v-if="entry.offPathNote" class="option-off-path-note">{{ entry.offPathNote }}</div>
    <div v-if="entry.trainingNote" class="option-off-path-note">{{ entry.trainingNote }}</div>
    <div v-if="entry.reputationNote" class="option-off-path-note">{{ entry.reputationNote }}</div>
    <QuestSteps v-if="view.quest" :quest-id="view.quest.questId" :quest-name="view.quest.name" :snapshot="snapshot" />
    <ul v-else-if="view.sourceLine" class="sources"><SourceLine :source="view.sourceLine" /></ul>
    <div v-if="view.price !== null" class="plan-entry-price">{{ view.priceLabel }}<MoneyAmount :copper="view.price" /></div>
    <div v-if="view.unknownText" class="muted">{{ view.unknownText }}</div>
    <div v-if="view.enchant" class="plan-entry-enchant" :title="view.enchant.materials">{{ view.enchant.text }}<MoneyAmount v-if="view.enchant.price !== null" :copper="view.enchant.price" /></div>
  </li>
</template>
