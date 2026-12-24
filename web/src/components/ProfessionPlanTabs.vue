<script setup lang="ts">
import type { PlanPath } from "../types.ts";
import type { PlanTab } from "../ui/profession-stage-rows.ts";
import { MAKING_PLAN_LABEL } from "../ui/planning.ts";
import MoneyAmount from "./MoneyAmount.vue";
import NetAmount from "./NetAmount.vue";

defineProps<{ tabs: PlanTab[] }>();
const emit = defineEmits<{ choose: [path: PlanPath] }>();

function tabClasses(tab: PlanTab): string {
  if (tab.open) {
    return "guide-tab guide-tab-open";
  }
  return "guide-tab";
}

function numbersShown(tab: PlanTab): boolean {
  return tab.hasPlan && !tab.busy;
}

function chosen(tab: PlanTab): void {
  emit("choose", tab.path);
}
</script>

<template>
  <div class="guide-tabs" role="tablist" aria-label="Plan">
    <button v-for="tab in tabs" :key="tab.path" type="button" role="tab" :aria-selected="tab.open" :class="tabClasses(tab)" @click="chosen(tab)">
      <span class="guide-tab-head">
        <span class="guide-tab-title">{{ tab.title }}</span>
        <span v-if="tab.busy" class="muted">{{ MAKING_PLAN_LABEL }}</span>
        <span v-else-if="tab.sameAsEasy" class="guide-tab-net muted">same plan</span>
        <span v-else-if="tab.hasPlan" class="guide-tab-net"><NetAmount :copper="tab.net">{{ "net " }}</NetAmount></span>
        <span v-else class="muted">No plan yet</span>
      </span>
      <span v-if="tab.sameAsEasy" class="guide-tab-numbers muted">Nothing here sells for more on the auction house.</span>
      <span v-else-if="numbersShown(tab)" class="guide-tab-numbers muted" :title="tab.numbersTitle">{{ "costs " }}<MoneyAmount :copper="tab.total" />{{ " · pays back " }}<MoneyAmount :copper="tab.moneyBack" /></span>
      <span v-if="tab.showsRisk" class="guide-tab-risk"><MoneyAmount :copper="tab.salesBack" />{{ " of that needs auction house sales" }}</span>
    </button>
  </div>
</template>
