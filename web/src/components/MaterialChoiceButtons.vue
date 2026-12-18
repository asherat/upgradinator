<script setup lang="ts">
import { computed } from "vue";
import type { ChoosableMode } from "../crafting-plan.ts";
import type { MaterialChoice } from "../ui/material-choice.ts";
import MoneyAmount from "./MoneyAmount.vue";

const props = defineProps<{ choices: MaterialChoice[] }>();

const hasChoices = computed(function anyChoice() {
  return props.choices.length > 0;
});

const emit = defineEmits<{ choose: [mode: ChoosableMode] }>();

function chosen(choice: MaterialChoice): void {
  emit("choose", choice.mode);
}
</script>

<template>
  <span v-if="hasChoices" class="mode-buttons"><button v-for="choice in choices" :key="choice.mode" :class="choice.classes" type="button" :aria-pressed="choice.pressed" @click="chosen(choice)"><svg viewBox="0 0 24 24" class="mode-icon" aria-hidden="true"><path :d="choice.iconPath" /></svg>{{ choice.label }}<span class="mode-value"><MoneyAmount v-if="choice.showsMoney" :copper="choice.copper" /><template v-else>{{ choice.text }}</template></span></button></span>
</template>
