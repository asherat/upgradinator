<script setup lang="ts">
import { computed } from "vue";
import { professionGuideChecklistLineView } from "../ui/profession-checklist.ts";
import type { ChecklistLine } from "../ui/profession-checklist.ts";
import CraftingItemLabel from "./CraftingItemLabel.vue";
import MoneyAmount from "./MoneyAmount.vue";
import RecipeSourceLines from "./RecipeSourceLines.vue";

const props = defineProps<{ line: ChecklistLine }>();
const emit = defineEmits<{ toggle: []; skipRecipe: [recipeId: number] }>();

const view = computed(function lineView() {
  return professionGuideChecklistLineView(props.line);
});

function toggled(): void {
  emit("toggle");
}

function recipeSkipped(): void {
  if (props.line.pattern !== null) {
    emit("skipRecipe", props.line.pattern.key);
  }
}
</script>

<template>
  <li :class="view.lineClasses">
    <label class="guide-check-main">
      <input type="checkbox" :checked="line.done" @change="toggled">
      <span :class="view.textClasses">
        <span v-if="line.person" class="guide-check-label">{{ line.labelStart }}<span :class="line.personClass">{{ line.person }}</span>{{ line.labelEnd }}</span>
        <span v-else class="guide-check-label">{{ line.label }}</span>
        <template v-if="line.pattern"><CraftingItemLabel :item-id="line.pattern.itemId" :link-item-id="line.pattern.patternItemId" /><span class="muted guide-check-detail">{{ line.pattern.where }}</span></template>
        <span v-for="item in line.items" :key="item.key" class="guide-check-item">{{ item.quantity }} <CraftingItemLabel :item-id="item.itemId" /><span v-if="item.detail" class="muted guide-check-detail">{{ item.detail }}</span></span>
        <span v-if="line.note" class="muted guide-check-detail guide-check-note">{{ line.note }}</span>
      </span>
    </label>
    <span v-if="line.hasCost" class="guide-check-cost"><MoneyAmount v-if="line.hasPrice" :copper="line.cost" /><span v-else class="muted">no price</span></span>
    <div v-if="line.pattern" class="guide-check-pattern">
      <RecipeSourceLines :source="line.pattern.source" />
      <span class="guide-check-skip"><button type="button" class="link" :disabled="view.busy" @click="recipeSkipped">{{ view.skipLabel }}</button><span v-if="view.skipNote" class="muted">: {{ view.skipNote.text }}<MoneyAmount v-if="view.skipNote.copper !== null" :copper="view.skipNote.copper" />{{ view.skipNote.after }}</span></span>
    </div>
    <slot />
  </li>
</template>
