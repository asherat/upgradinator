<script setup lang="ts">
import { computed } from "vue";
import { professionGuideStageView } from "../ui/profession-stage-rows.ts";
import type { StageRow } from "../ui/profession-stage-rows.ts";
import type { PrepTick } from "../types.ts";
import ClassIcon from "./ClassIcon.vue";
import MoneyAmount from "./MoneyAmount.vue";
import NetAmount from "./NetAmount.vue";
import ProfessionGuideChecklistGroup from "./ProfessionGuideChecklistGroup.vue";
import ProfessionGuideChecklistLine from "./ProfessionGuideChecklistLine.vue";
import ProfessionGuideLearnStep from "./ProfessionGuideLearnStep.vue";
import ProfessionGuideMaterialTree from "./ProfessionGuideMaterialTree.vue";
import ProfessionGuidePrepStep from "./ProfessionGuidePrepStep.vue";
import ProfessionGuideStep from "./ProfessionGuideStep.vue";
import RecipeSourceLines from "./RecipeSourceLines.vue";

const props = defineProps<{ stage: StageRow; showsTotals: boolean }>();
const emit = defineEmits<{ toggleStep: [indexes: number[]]; togglePreps: [ticks: PrepTick[]]; toggleBought: [key: string, bought: boolean]; toggleTask: [key: string, done: boolean]; toggleAll: []; skipRecipe: [recipeId: number] }>();

const view = computed(function stageView() {
  return professionGuideStageView(props.stage);
});

function stepToggled(indexes: number[]): void {
  emit("toggleStep", indexes);
}

function prepToggled(ticks: PrepTick[]): void {
  emit("togglePreps", ticks);
}

function materialToggled(key: string, bought: boolean): void {
  emit("toggleBought", key, bought);
}

function taskToggled(key: string, done: boolean): void {
  emit("toggleTask", key, done);
}

function allToggled(): void {
  emit("toggleAll");
}

function recipeSkipped(recipeId: number): void {
  emit("skipRecipe", recipeId);
}
</script>

<template>
  <component :is="view.wrapperTag" class="guide-stage">
    <component :is="view.headTag" class="guide-stage-header">
      <span v-if="stage.finished" class="guide-group-fold guide-stage-fold" aria-hidden="true"><span class="material-chevron guide-group-chevron guide-stage-chevron">›</span></span>
      <h2>{{ stage.title }}</h2>
      <span class="muted guide-stage-progress">{{ stage.progress }}</span>
      <span v-if="showsTotals" class="guide-stage-cost">{{ "Cost " }}<MoneyAmount :copper="stage.cost" /><span v-if="stage.moneyBack > 0" class="muted">{{ " · back " }}<MoneyAmount :copper="stage.moneyBack" /></span><span class="muted">{{ " · running total " }}<NetAmount :copper="stage.runningTotal" /></span></span>
    </component>
    <div v-if="stage.hasRequirements" class="guide-requirements">
      <p class="guide-requirements-label">Needs</p>
      <ul>
        <li v-for="requirement in stage.requirements" :key="requirement.key" :class="requirement.classes"><span class="guide-requirement-mark" aria-hidden="true">{{ requirement.mark }}</span><span class="guide-requirement-text">{{ requirement.text }}<RecipeSourceLines v-if="requirement.source" :source="requirement.source" /></span><span v-if="requirement.cost > 0" class="guide-requirement-cost"><MoneyAmount :copper="requirement.cost" /></span></li>
      </ul>
    </div>
    <h3 v-if="view.hasGroups" class="guide-ready-title">Get ready</h3>
    <ProfessionGuideChecklistGroup v-for="group in stage.groups" :key="group.key" :group="group" :tick-all-label="stage.tickAllLabel" :has-materials="stage.hasMaterials" :export-name="stage.exportName" :to-buy="stage.toBuy" :has-to-buy="stage.hasToBuy" @toggle-bought="materialToggled" @toggle-task="taskToggled" @toggle-all="allToggled" @skip-recipe="recipeSkipped" />
    <div class="guide-group-head guide-craft-head">
      <span class="guide-group-number">{{ stage.craftNumber }}</span>
      <h3 class="guide-group-title"><ClassIcon :url="stage.craftLook.icon" /><span :class="stage.craftLook.nameClass">{{ stage.craftName }}</span><span>· craft</span></h3>
    </div>
    <ol class="crafting-list guide-steps">
      <template v-for="row in stage.steps" :key="row.key">
        <ProfessionGuideLearnStep v-for="learn in row.learn" :key="learn.key" :learn="learn" @toggle="taskToggled(learn.tickKey, learn.done)" />
        <ProfessionGuideChecklistLine v-for="craft in row.firstCrafts" :key="craft.line.key" :line="craft.line" class="panel guide-first-craft" @toggle="prepToggled(craft.ticks)"><ProfessionGuideMaterialTree :rows="craft.materialTree" class="guide-first-craft-tree" /></ProfessionGuideChecklistLine>
        <ProfessionGuidePrepStep v-for="prep in row.prep" :key="prep.key" :prep="prep" @toggle="prepToggled([prep.tick])" />
        <ProfessionGuideStep :step="row.step" :from="row.from" :crafts-text="row.craftsText" :crafts-hint="row.craftsHint" :first-batch="row.firstBatch" :first-batch-hint="row.firstBatchHint" :bar="row.bar" :done="row.done" :keep="row.keep" :uses="row.uses" :money-back="row.moneyBack" :cooldown="row.cooldown" :recipe="row.recipe" :material-tree="row.materialTree" @toggle="stepToggled(row.indexes)" @skip-recipe="recipeSkipped" />
      </template>
    </ol>
  </component>
</template>
