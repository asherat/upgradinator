<script setup lang="ts">
import { computed } from "vue";
import { gainOf } from "../ui/money-amount.ts";
import MoneyAmount from "./MoneyAmount.vue";

const props = defineProps<{ copper: number }>();

const gain = computed(function gainShown() {
  return gainOf(props.copper);
});
</script>

<template>
  <span v-if="gain > 0" class="gain-positive">{{ "+" }}<MoneyAmount :copper="gain" />{{ " back" }}</span>
  <template v-else><slot /><MoneyAmount :copper="copper" /></template>
</template>
