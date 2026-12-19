<script setup lang="ts">
import { computed } from "vue";
import "../legacy.ts";
import type { Candidate, Character, SlotDefinition, Snapshot } from "../types.ts";
import { hideItem } from "../ui/not-interested.ts";
import { togglePick } from "../ui/gear-plan.ts";
import type { OptionKind } from "../ui/upgrade-card.ts";
import { upgradeOptionPickView, upgradeOptionView } from "../ui/upgrade-option.ts";
import AppIcon from "./AppIcon.vue";
import ComparisonTooltip from "./ComparisonTooltip.vue";
import ItemIcon from "./ItemIcon.vue";
import MoneyAmount from "./MoneyAmount.vue";
import SourceLine from "./SourceLine.vue";
import WowheadLink from "./WowheadLink.vue";

const props = defineProps<{ kind: OptionKind; candidate: Candidate; character: Character; snapshot: Snapshot; slotDefinition: SlotDefinition }>();

const view = computed(function optionView() {
  return upgradeOptionView(props.kind, props.candidate, props.character, props.snapshot, props.slotDefinition);
});

const pickView = computed(function optionPickView() {
  return upgradeOptionPickView(props.kind, props.candidate.item, props.character, props.slotDefinition.key);
});

function pick(): void {
  togglePick(props.slotDefinition.key, props.candidate.item);
}

function rowClicked(event: MouseEvent): void {
  if ((event.target as HTMLElement).closest("a, button")) {
    return;
  }
  pick();
}

function notInterested(): void {
  hideItem(props.candidate.item.id);
}
</script>

<template>
  <div :class="pickView.rowClass" @click="rowClicked">
    <div class="upgrade-item" tabindex="0">
      <ItemIcon :item="view.item" size="icon-medium" />
      <div class="upgrade-name">
        <span class="upgrade-title"><WowheadLink :item="view.item" /><span v-if="view.pill" class="upgrade-pill" :title="view.pill.title"><AppIcon :name="view.pill.icon" />{{ view.pill.text }}</span></span>
        <span class="upgrade-meta">{{ view.subtitle }}<template v-if="view.suffixName"> · {{ view.suffixName }}</template></span>
      </div>
      <ComparisonTooltip :tooltip="view.tooltip" extra-class="tooltip-comparison" />
    </div>
    <ul class="upgrade-sources">
      <li v-if="view.auctionOnly"><AppIcon name="auction" />{{ view.auctionOnly }}</li>
      <template v-else>
        <SourceLine v-for="row in view.shownSources" :key="row.key" :source="row.source" />
        <li v-if="view.moreSources" class="muted">{{ view.moreSources }}</li>
      </template>
    </ul>
    <div class="upgrade-prices">
      <span v-for="price in view.prices" :key="price.key" class="upgrade-price" :title="price.title"><span class="upgrade-price-amount">{{ price.label }} <MoneyAmount v-if="price.copper !== null" :copper="price.copper" short /></span><small v-if="price.note" class="upgrade-price-note">{{ price.note }}</small></span>
      <span v-if="view.goldShortText" class="upgrade-too-expensive" :title="view.goldShortText"><AppIcon name="tooExpensive" /><span class="visually-hidden">{{ view.goldShortText }}</span></span>
    </div>
    <div :class="view.gain.className"><strong v-if="view.gain.share">{{ view.gain.share }}</strong><small>{{ view.gain.amount }}</small></div>
    <div class="upgrade-actions">
      <button type="button" class="pick-toggle" :aria-label="pickView.button.label" :title="pickView.button.label" :aria-pressed="pickView.picked" @click="pick"><AppIcon :name="pickView.button.icon" /></button>
      <span v-if="!view.isOffPath" class="upgrade-more">
        <button type="button" class="icon-button" :aria-label="view.notInterestedLabel" title="Not interested" @click="notInterested"><AppIcon name="notInterested" /></button>
        <button v-for="skipper in view.skippers" :key="skipper.name" type="button" class="icon-button" :aria-label="skipper.label" :title="skipper.label" @click="skipper.skip"><AppIcon name="skip" /></button>
      </span>
    </div>
    <p v-if="view.notes" class="upgrade-notes">
      <span v-if="view.notes.offPath" class="upgrade-off-path-note"><AppIcon name="locked" />{{ view.notes.offPath }}</span>
      <span v-if="view.notes.reputation" class="upgrade-requirement"><AppIcon name="locked" />{{ view.notes.reputation }}</span>
      <span v-if="view.notes.training" class="upgrade-requirement"><AppIcon name="locked" />{{ view.notes.training }}</span>
      <span v-if="view.notes.setBreak" class="upgrade-set-break">{{ view.notes.setBreak }}</span>
      <span v-if="view.notes.badge" :class="view.notes.badge.className">{{ view.notes.badge.text }}</span>
    </p>
  </div>
</template>
