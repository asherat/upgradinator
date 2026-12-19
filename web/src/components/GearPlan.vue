<script setup lang="ts">
import { computed } from "vue";
import "../legacy.ts";
import { addBestUpgrades, canUndoEmptyPlan, emptyPlan, gearPlanView, undoEmptyPlan } from "../ui/gear-plan.ts";
import AppIcon from "./AppIcon.vue";
import MoneyAmount from "./MoneyAmount.vue";
import PlanEntry from "./PlanEntry.vue";

const view = computed(function planView() {
  return gearPlanView();
});

const canUndoEmpty = computed(function emptiedRecently() {
  return canUndoEmptyPlan();
});
</script>

<template>
  <template v-if="view">
    <p v-if="canUndoEmpty" class="undo-notice" role="status">Emptied your gear plan. <button type="button" class="link" @click="undoEmptyPlan">Undo</button></p>
    <template v-if="!view.hasPicks">
      <p class="muted">Click the upgrades you want on the left. They show up here, grouped by where to get them along your leveling path.</p>
      <button v-if="view.hasUpgrades" type="button" class="primary" @click="addBestUpgrades">Add the best upgrade for every slot</button>
    </template>
    <p v-if="view.cost" class="plan-cost">
      <span>{{ "Buying it all: " }}<MoneyAmount :copper="view.cost.total" /></span>
      <span v-if="view.cost.moneyWhenShort !== null" class="muted summary-gold-short"><span class="upgrade-too-expensive" aria-hidden="true"><AppIcon name="tooExpensive" /></span>{{ "you have " }}<MoneyAmount :copper="view.cost.moneyWhenShort" /></span>
    </p>
    <section v-for="group in view.groups" :key="group.key" class="plan-group">
      <h3 class="plan-group-title">{{ group.title }}</h3>
      <ol class="plan-entries">
        <PlanEntry v-for="entry in group.entries" :key="entry.key" :entry="entry" :snapshot="view.snapshot" />
      </ol>
      <a v-if="group.showsCraftAll" class="button-link primary" :href="group.craftAll">Craft all</a>
    </section>
    <div v-if="view.hasPicks"><button type="button" class="link" @click="emptyPlan">Empty the plan</button></div>
  </template>
</template>
