<script setup lang="ts">
import { computed } from "vue";
import { comparisonTooltipView } from "../ui/comparison-tooltip.ts";
import type { Tooltip } from "../ui/tooltip.ts";

const props = defineProps<{ tooltip: Tooltip; extraClass: string; label?: string }>();

const view = computed(function tooltipView() {
  return comparisonTooltipView(props.tooltip, props.extraClass);
});
</script>

<template>
  <span :class="view.classes"><span v-if="label" class="tooltip-label">{{ label }}</span><span :class="view.titleClasses">{{ tooltip.title }}</span><span class="tooltip-subtitle">{{ tooltip.subtitle }}</span><span v-for="line in view.lines" :key="line.key" :class="line.classes"><img v-if="line.iconUrl" class="class-icon" :src="line.iconUrl" alt="" width="16" height="16" loading="lazy"><span v-if="line.name" :class="line.nameClass">{{ line.name }}</span>{{ line.text }}</span></span>
</template>
