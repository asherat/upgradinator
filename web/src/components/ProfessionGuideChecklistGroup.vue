<script setup lang="ts">
import { computed } from "vue";
import { professionGuideChecklistGroupView } from "../ui/profession-checklist.ts";
import type { ChecklistGroup, ChecklistLine } from "../ui/profession-checklist.ts";
import type { ExportLine } from "../ui/shopping-export.ts";
import ClassIcon from "./ClassIcon.vue";
import CraftingItemLabel from "./CraftingItemLabel.vue";
import MoneyAmount from "./MoneyAmount.vue";
import ProfessionGuideChecklistLine from "./ProfessionGuideChecklistLine.vue";
import ShoppingCopyButtons from "./ShoppingCopyButtons.vue";

const props = defineProps<{ group: ChecklistGroup; tickAllLabel: string; hasMaterials: boolean; exportName: string; toBuy: ExportLine[]; hasToBuy: boolean }>();
const emit = defineEmits<{ toggleBought: [key: string, bought: boolean]; toggleTask: [key: string, done: boolean]; toggleAll: []; skipRecipe: [recipeId: number] }>();

const view = computed(function groupView() {
  return professionGuideChecklistGroupView(props.group, props.hasMaterials, props.hasToBuy);
});

function lineToggled(line: ChecklistLine): void {
  if (line.tick === "bought") {
    emit("toggleBought", line.key, line.done);
  } else {
    emit("toggleTask", line.key, line.done);
  }
}

function allToggled(): void {
  emit("toggleAll");
}

function recipeSkipped(recipeId: number): void {
  emit("skipRecipe", recipeId);
}
</script>

<template>
  <component :is="view.wrapperTag" :class="view.groupClasses" v-bind="view.wrapperAttributes">
    <component :is="view.headTag" class="guide-group-head">
      <span class="guide-group-number">{{ group.number }}</span>
      <h3 class="guide-group-title"><ClassIcon :url="group.look.icon" /><span :class="group.look.nameClass">{{ group.name }}</span><span v-if="group.place">{{ group.place }}</span></h3>
      <span v-if="group.subtitle" class="muted guide-group-subtitle">{{ group.subtitle }}</span>
      <span class="guide-group-summary">
        <span v-if="view.summary.progress" class="muted">{{ view.summary.progress }}</span>
        <MoneyAmount v-if="view.summary.cost > 0" :copper="view.summary.cost" />
      </span>
      <span v-if="group.folds" class="guide-group-fold" aria-hidden="true"><span class="material-chevron guide-group-chevron">›</span></span>
    </component>
    <button v-if="view.showsTickAll" type="button" class="link guide-group-action" @click="allToggled">{{ tickAllLabel }}</button>
    <ul class="guide-check-list">
      <ProfessionGuideChecklistLine v-for="line in group.lines" :key="line.key" :line="line" @toggle="lineToggled(line)" @skip-recipe="recipeSkipped" />
    </ul>
    <p v-if="view.hasBags" class="muted guide-group-bags">
      <span>Already in your bags:</span>
      <span v-for="item in group.bags" :key="item.key" class="guide-check-item">{{ item.quantity }} <CraftingItemLabel :item-id="item.itemId" /></span>
    </p>
    <p v-if="view.hasVendorTips" class="muted guide-group-bags guide-group-vendor">
      <span>If a vendor has them:</span>
      <span v-if="view.hasVendorBuys" class="guide-vendor-buy">buy</span>
      <span v-for="tip in view.vendorBuys" :key="tip.itemId" class="guide-check-item"><CraftingItemLabel :item-id="tip.itemId" /><MoneyAmount :copper="tip.price" /></span>
      <span v-if="view.hasVendorAvoids" class="guide-vendor-avoid">avoid</span>
      <span v-for="tip in view.vendorAvoids" :key="tip.itemId" class="guide-check-item"><CraftingItemLabel :item-id="tip.itemId" /></span>
    </p>
    <ShoppingCopyButtons v-if="view.showsCopyButtons" :list-name="exportName" :lines="toBuy" />
  </component>
</template>
