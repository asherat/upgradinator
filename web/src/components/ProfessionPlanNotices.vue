<script setup lang="ts">
import type { StepRoutes } from "../profession-step-materials.ts";
import type { NewPlanHint } from "../ui/profession-page.ts";
import type { RouteSaving } from "../ui/profession-stage-rows.ts";

const props = defineProps<{ undoesNewPlan: boolean; routeSaving: RouteSaving | null; newPlan: NewPlanHint | null; busy: boolean; freshPlanLabel: string }>();
const emit = defineEmits<{ undo: []; switchRoutes: [choices: StepRoutes]; freshPlan: [] }>();

function undone(): void {
  emit("undo");
}

function switched(): void {
  if (props.routeSaving !== null) {
    emit("switchRoutes", props.routeSaving.choices);
  }
}

function freshPlanChosen(): void {
  emit("freshPlan");
}
</script>

<template>
  <p v-if="undoesNewPlan" class="undo-notice" role="status">Made a new plan. <button type="button" class="link" @click="undone">Undo</button></p>
  <p v-if="routeSaving" class="verdict-good guide-route-saving">{{ routeSaving.text }} <button type="button" class="link" @click="switched">Switch</button></p>
  <p v-if="newPlan" class="verdict-good guide-new-plan">{{ newPlan.text }} <button type="button" class="link" :disabled="busy" @click="freshPlanChosen">{{ freshPlanLabel }}</button></p>
</template>
