<script setup lang="ts">
import { computed } from "vue";
import "../legacy.ts";
import type { GuideStep } from "../profession-guide.ts";
import { professionGuideStepView, stepSkipView } from "../ui/profession-step-rows.ts";
import type { MaterialTreeRow, SkillBar, StepMoneyBackView } from "../ui/profession-step-rows.ts";
import type { Tooltip } from "../ui/tooltip.ts";
import ComparisonTooltip from "./ComparisonTooltip.vue";
import CraftingItemLabel from "./CraftingItemLabel.vue";
import MoneyAmount from "./MoneyAmount.vue";
import ProfessionGuideMaterialTree from "./ProfessionGuideMaterialTree.vue";
import ProfessionGuideSkillBar from "./ProfessionGuideSkillBar.vue";

const props = defineProps<{ step: GuideStep; from: number; craftsText: string; craftsHint: string; firstBatch: string; firstBatchHint: string; bar: SkillBar; done: boolean; keep: string; uses: string; moneyBack: StepMoneyBackView | null; cooldown: string; recipe: Tooltip; materialTree: MaterialTreeRow[] }>();
const emit = defineEmits<{ toggle: []; skipRecipe: [recipeId: number] }>();

const view = computed(function stepView() {
  return professionGuideStepView(props.step, props.from, props.done, props.moneyBack, props.materialTree);
});

const skip = computed(function skipView() {
  return stepSkipView(props.step.recipeId);
});

function toggled(): void {
  emit("toggle");
}

function recipeSkipped(): void {
  emit("skipRecipe", props.step.recipeId);
}
</script>

<template>
  <li :class="view.rowClasses">
    <label class="guide-step-check"><input type="checkbox" :checked="done" @change="toggled"><span class="guide-step-range">{{ view.range }}</span></label>
    <div class="guide-step-body">
      <div class="guide-step-title">
        <ProfessionGuideSkillBar :bar="bar" />
        <span :title="craftsHint">{{ craftsText }}</span>
        <span v-if="firstBatch" class="muted guide-step-batch" :title="firstBatchHint" tabindex="0">· {{ firstBatch }}</span>
        <span class="recipe-hover">
          <CraftingItemLabel v-if="view.knownItemId" :item-id="view.knownItemId" />
          <strong v-else tabindex="0">{{ view.name }}</strong>
          <ComparisonTooltip :tooltip="recipe" extra-class="tooltip-recipe" />
        </span>
        <span class="guide-step-end">
          <span v-if="moneyBack" class="guide-step-cost guide-step-net" :title="moneyBack.hover" tabindex="0"><span class="muted">{{ "net " }}</span><span :class="view.netClasses"><MoneyAmount :copper="moneyBack.net" /></span></span>
          <span v-else class="guide-step-cost"><MoneyAmount :copper="step.cost" /></span>
          <button type="button" class="link guide-step-skip" :disabled="skip.busy" @click="recipeSkipped">{{ skip.label }}</button>
        </span>
      </div>
      <ProfessionGuideMaterialTree v-if="view.hasMaterialTree" :rows="materialTree" />
      <p v-else class="muted guide-step-reagents">{{ view.reagents }}</p>
      <p v-if="cooldown" class="guide-step-reagents verdict-bad">{{ cooldown }}</p>
      <p v-if="uses" class="muted guide-step-reagents">{{ uses }}</p>
      <p v-if="keep" class="guide-step-craft-first">{{ keep }}</p>
    </div>
  </li>
</template>
