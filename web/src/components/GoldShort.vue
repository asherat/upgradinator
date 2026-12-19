<script setup lang="ts">
import AppIcon from "./AppIcon.vue";
import MoneyAmount from "./MoneyAmount.vue";

defineProps<{ copper: number }>();
</script>

<template>
  <span class="muted summary-gold-short"><span class="upgrade-too-expensive" aria-hidden="true"><AppIcon name="tooExpensive" /></span>{{ "you have " }}<MoneyAmount :copper="copper" /></span>
</template>
