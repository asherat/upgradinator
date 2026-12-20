<script setup lang="ts">
import { computed } from "vue";
import type { ChoosableMode, PlanNode } from "../crafting-plan.ts";
import { chooseMode, planTreeNodeView } from "../ui/crafting-page.ts";
import CraftingItemLabel from "./CraftingItemLabel.vue";
import MaterialChoiceButtons from "./MaterialChoiceButtons.vue";
import MoneyOrUnknown from "./MoneyOrUnknown.vue";

const props = defineProps<{ node: PlanNode; isMaterial?: boolean }>();

const view = computed(function nodeView() {
  return planTreeNodeView(props.node, props.isMaterial === true);
});

function chosen(mode: ChoosableMode): void {
  chooseMode(props.node.itemId, mode);
}
</script>

<template>
  <li class="tree-node">
    <div class="tree-row">
      <span class="tree-name"><CraftingItemLabel :item-id="node.itemId" /><span class="tree-quantity">{{ view.quantity }}</span></span>
      <MaterialChoiceButtons :choices="view.choices" @choose="chosen" />
      <MoneyOrUnknown :copper="node.cost" :missing="node.missingPrice" />
    </div>
    <div class="tree-explanation muted">{{ view.explanation }}</div>
    <ul v-if="view.hasChildren" class="tree-children">
      <PlanTreeNode v-for="child in view.children" :key="child.key" :node="child.node" is-material />
    </ul>
  </li>
</template>
