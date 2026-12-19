<script setup lang="ts">
import { computed } from "vue";
import { professionGuideSidebarView } from "../ui/profession-stage-rows.ts";
import type { CharacterTaking, ShoppingRow, TakingRow } from "../ui/profession-stage-rows.ts";
import AppIcon from "./AppIcon.vue";
import ClassIcon from "./ClassIcon.vue";
import CraftingItemLabel from "./CraftingItemLabel.vue";
import MoneyAmount from "./MoneyAmount.vue";
import ShoppingCopyButtons from "./ShoppingCopyButtons.vue";

const props = defineProps<{ title: string; total: number; moneyBack: number; stillToBuy: number; crafterMoney: number | null; shopping: ShoppingRow[]; otherCharacters: CharacterTaking[]; bank: TakingRow[] }>();

const emit = defineEmits<{ toggleCharacter: [name: string] }>();

const view = computed(function sidebarView() {
  return professionGuideSidebarView(props);
});

function characterToggled(name: string): void {
  emit("toggleCharacter", name);
}
</script>

<template>
  <aside class="crafting-summary">
    <section class="panel">
      <div class="muted summary-label">Still to buy</div>
      <div class="summary-headline summary-big"><MoneyAmount :copper="stillToBuy" /></div>
      <div class="muted">{{ "net for the plan " }}<MoneyAmount :copper="view.net" /></div>
      <div v-if="view.isShortOfGold" class="muted summary-gold-short"><span class="upgrade-too-expensive" aria-hidden="true"><AppIcon name="tooExpensive" /></span>{{ "you have " }}<MoneyAmount :copper="view.crafterMoney" /></div>
    </section>
    <details v-if="view.hasShopping" class="panel summary-details">
      <summary>{{ view.shoppingLabel }}</summary>
      <template v-for="group in view.shoppingGroups" :key="group.key">
        <p class="muted guide-buy-place">{{ group.label }}</p>
        <ul class="summary-list">
          <li v-for="row in group.rows" :key="row.key" class="guide-shopping">
            <span class="guide-material-name">{{ row.quantity }} <CraftingItemLabel :item-id="row.itemId" /></span>
            <span v-if="row.hasPrice" class="summary-value"><MoneyAmount :copper="row.cost" /></span>
            <span v-else class="summary-value muted">no price</span>
          </li>
        </ul>
      </template>
      <ShoppingCopyButtons :list-name="title" :lines="view.shoppingExport" />
    </details>
    <details v-if="view.hasOtherCharacters" class="panel summary-details">
      <summary>{{ view.otherCharactersLabel }}</summary>
      <p class="muted guide-character-hint">Untick a character to keep its materials out of this plan, so the plan buys instead.</p>
      <template v-for="group in view.otherCharacters" :key="group.key">
        <label :class="group.toggleClasses"><input type="checkbox" :checked="group.included" @change="characterToggled(group.character)"><ClassIcon :url="group.look.icon" /><strong :class="group.look.nameClass">{{ group.character }}</strong><span v-if="!group.included" class="muted">· ignored for this plan</span></label>
        <ul v-if="group.included" class="summary-list">
          <li v-for="row in group.rows" :key="row.key" class="guide-collect">
            <span class="guide-material-name">{{ row.quantity }} <CraftingItemLabel :item-id="row.itemId" /></span>
            <span class="muted guide-collect-places">{{ row.places }}</span>
            <span v-if="row.note" class="guide-collect-note">{{ row.note }}</span>
          </li>
        </ul>
      </template>
    </details>
    <details v-if="view.hasBank" class="panel summary-details">
      <summary>{{ view.bankLabel }}</summary>
      <ul class="summary-list">
        <li v-for="row in bank" :key="row.key" class="guide-collect">
          <span class="guide-material-name">{{ row.quantity }} <CraftingItemLabel :item-id="row.itemId" /></span>
          <span class="muted guide-collect-places">{{ row.places }}</span>
        </li>
      </ul>
    </details>
  </aside>
</template>
