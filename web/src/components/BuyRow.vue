<script setup lang="ts">
import { computed } from "vue";
import "../legacy.ts";
import type { Character, SlotDefinition, Snapshot } from "../types.ts";
import { buyRowPickView, buyRowView } from "../ui/buy-list.ts";
import type { BuyCandidate } from "../ui/buy-list.ts";
import { togglePick } from "../ui/gear-plan.ts";
import { hideItem } from "../ui/not-interested.ts";
import AppIcon from "./AppIcon.vue";
import ComparisonTooltip from "./ComparisonTooltip.vue";
import ItemIcon from "./ItemIcon.vue";
import MoneyAmount from "./MoneyAmount.vue";
import WowheadLink from "./WowheadLink.vue";

const props = defineProps<{ candidate: BuyCandidate; character: Character; snapshot: Snapshot; slotDefinition: SlotDefinition }>();

const view = computed(function rowView() {
  return buyRowView(props.candidate, props.character, props.snapshot, props.slotDefinition);
});

const pickView = computed(function rowPickView() {
  return buyRowPickView(props.candidate, props.character, props.slotDefinition.key);
});

function pick(): void {
  togglePick(props.slotDefinition.key, props.candidate.item);
}

function rowClicked(event: MouseEvent): void {
  if (pickView.value.button === null || (event.target as HTMLElement).closest("a, button")) {
    return;
  }
  pick();
}

function notInterested(): void {
  hideItem(props.candidate.item.id);
}
</script>

<template>
  <li :class="pickView.rowClass" @click="rowClicked">
    <div class="upgrade-item" tabindex="0">
      <ItemIcon :item="candidate.item" size="icon-medium" />
      <div class="upgrade-name">
        <span class="upgrade-title"><WowheadLink :item="candidate.item" /></span>
        <span v-for="line in view.lines" :key="line" class="upgrade-meta">{{ line }}</span>
      </div>
      <ComparisonTooltip :tooltip="view.tooltip" extra-class="tooltip-comparison" />
    </div>
    <div class="buy-wear">{{ view.wear }}</div>
    <div class="buy-cost">
      <span v-if="view.cost.text || view.cost.copper !== null">{{ view.cost.text }}<MoneyAmount v-if="view.cost.copper !== null" :copper="view.cost.copper" short /></span>
      <span v-if="view.cost.enchantCopper !== null" class="buy-enchant-cost" :title="view.cost.materials">{{ "+ " }}<MoneyAmount :copper="view.cost.enchantCopper" short /></span>
      <span v-if="view.cost.goldShortText" class="upgrade-too-expensive" :title="view.cost.goldShortText"><AppIcon name="tooExpensive" /><span class="visually-hidden">{{ view.cost.goldShortText }}</span></span>
    </div>
    <div :class="view.gain.className"><strong v-if="view.gain.share">{{ view.gain.share }}</strong><small>{{ view.gain.amount }}</small></div>
    <div v-if="pickView.button" class="upgrade-actions">
      <button type="button" class="pick-toggle" :aria-label="pickView.button.label" :title="pickView.button.label" :aria-pressed="pickView.picked" @click="pick"><AppIcon :name="pickView.button.icon" /></button>
      <span class="upgrade-more">
        <button type="button" class="icon-button" :aria-label="view.notInterestedLabel" title="Not interested" @click="notInterested"><AppIcon name="notInterested" /></button>
      </span>
    </div>
    <p v-if="view.notes" class="upgrade-notes">
      <span v-for="requirement in view.notes.requirements" :key="requirement" class="upgrade-requirement"><AppIcon name="locked" />{{ requirement }}</span>
      <span v-if="view.notes.setBreak" class="upgrade-set-break">{{ view.notes.setBreak }}</span>
    </p>
  </li>
</template>
