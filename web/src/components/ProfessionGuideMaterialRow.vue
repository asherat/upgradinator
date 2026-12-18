<script setup lang="ts">
import { computed, ref } from "vue";
import type { ChoosableMode } from "../crafting-plan.ts";
import { isMaterialSource } from "../ui/material-choice.ts";
import { chooseMaterialSource } from "../ui/profession-page.ts";
import { materialChevronClasses, materialExpandLabel } from "../ui/profession-step-rows.ts";
import type { MaterialTreeRow } from "../ui/profession-step-rows.ts";
import ComparisonTooltip from "./ComparisonTooltip.vue";
import CraftingItemLabel from "./CraftingItemLabel.vue";
import MaterialChoiceButtons from "./MaterialChoiceButtons.vue";

const props = defineProps<{ row: MaterialTreeRow }>();

const isOpen = ref(false);

const chevronClasses = computed(function chevronState() {
  return materialChevronClasses(isOpen.value);
});

const expandLabel = computed(function expandText() {
  return materialExpandLabel(isOpen.value);
});

function toggled(): void {
  isOpen.value = !isOpen.value;
}

function chosen(mode: ChoosableMode): void {
  if (isMaterialSource(mode)) {
    chooseMaterialSource(props.row.itemId, mode);
  }
}
</script>

<template>
  <li :class="row.status">
    <div class="material-line">
      <button v-if="row.hasChildren" type="button" class="material-expand" :aria-expanded="isOpen" :aria-label="expandLabel" @click="toggled"><span :class="chevronClasses" aria-hidden="true">›</span></button>
      <span class="recipe-hover material-hover" tabindex="0"><span class="material-count">{{ row.count }}</span><CraftingItemLabel :item-id="row.itemId" /><ComparisonTooltip :tooltip="row.owners" extra-class="tooltip-recipe" /></span>
      <span v-if="row.fixedSource" class="muted material-fixed">{{ row.fixedSource }}</span>
      <MaterialChoiceButtons :choices="row.options" @choose="chosen" />
    </div>
    <ul v-if="isOpen" class="material-tree">
      <ProfessionGuideMaterialRow v-for="child in row.children" :key="child.key" :row="child" />
    </ul>
  </li>
</template>
