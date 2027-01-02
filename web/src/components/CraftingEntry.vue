<script setup lang="ts">
import { computed, nextTick } from "vue";
import type { Plan } from "../crafting-plan.ts";
import { changeQuantity, craftingEntryView, removeEntry, swapEntries } from "../ui/crafting-page.ts";
import CraftingItemHover from "./CraftingItemHover.vue";
import CraftingItemLabel from "./CraftingItemLabel.vue";
import MoneyAmount from "./MoneyAmount.vue";
import MoneyOrUnknown from "./MoneyOrUnknown.vue";
import PlanTreeNode from "./PlanTreeNode.vue";
import RecipeSourceLines from "./RecipeSourceLines.vue";

const props = defineProps<{ plan: Plan; index: number; moveUp: number | null; moveDown: number | null }>();

const view = computed(function entryView() {
  return craftingEntryView(props.plan, props.index, props.moveUp, props.moveDown);
});

function movedUp(): void {
  if (props.moveUp !== null) {
    swapEntries(props.index, props.moveUp);
  }
}

function movedDown(): void {
  if (props.moveDown !== null) {
    swapEntries(props.index, props.moveDown);
  }
}

function quantityChanged(event: Event): void {
  const field = event.target as HTMLInputElement;
  changeQuantity(props.index, field.value);
  field.value = view.value.quantity;
}

async function removed(event: Event): Promise<void> {
  const buttons = Array.from(document.querySelectorAll<HTMLElement>(".crafting-entry-remove"));
  const position = buttons.indexOf(event.currentTarget as HTMLElement);
  removeEntry(props.index);
  await nextTick();
  const left = document.querySelectorAll<HTMLElement>(".crafting-entry-remove");
  const next = left[Math.min(position, left.length - 1)] || document.getElementById("crafting-search");
  next?.focus();
}

</script>

<template>
  <li class="crafting-entry panel">
    <div class="crafting-entry-header">
      <h3 class="crafting-entry-title"><CraftingItemHover :item-id="plan.entry.itemId" /></h3>
      <input :id="view.quantityId" class="crafting-quantity" type="number" min="1" :value="view.quantity" aria-label="How many" @change="quantityChanged">
      <span v-if="view.moves.showsMoves" class="crafting-move"><button type="button" :disabled="view.moves.upDisabled" aria-label="Move up" @click="movedUp">↑</button><button type="button" :disabled="view.moves.downDisabled" aria-label="Move down" @click="movedDown">↓</button></span>
      <button class="link crafting-entry-remove" type="button" @click="removed">Remove</button>
    </div>
    <p v-if="view.isCrafted" class="crafting-verdict">{{ "Your plan costs " }}<MoneyOrUnknown :copper="plan.root.cost" :missing="plan.root.missingPrice" /><template v-if="view.verdict.isForSale">{{ " · ready-made " }}<MoneyAmount :copper="view.verdict.readyMade" /></template><template v-else>{{ ". Not for sale ready-made right now." }}</template><template v-if="view.verdict.hasSaving">{{ " · " }}<strong class="verdict-good">{{ "Crafting saves " }}<MoneyAmount :copper="view.verdict.saving" /></strong></template><template v-if="view.verdict.hasLoss">{{ " · " }}<strong class="verdict-bad">{{ "Buying it is cheaper by " }}<MoneyAmount :copper="view.verdict.loss" /></strong></template></p>
    <ul class="requirements">
      <li v-for="requirement in view.requirements.recipes" :key="requirement.key" class="requirement">{{ requirement.profession }}<CraftingItemLabel :item-id="requirement.itemId" /><span v-if="requirement.knownBy" class="requirement-met">{{ " (" + requirement.knownBy + ")" }}</span><template v-else><span v-if="requirement.learnCost" class="requirement-missing">{{ " · " }}<MoneyAmount :copper="requirement.learnCost" />{{ " to learn" }}</span><div v-if="requirement.source" class="recipe-source"><RecipeSourceLines :source="requirement.source" /></div></template></li>
      <li v-for="requirement in view.requirements.bindOnPickup" :key="requirement.key" class="requirement"><CraftingItemLabel :item-id="requirement.itemId" /><span class="requirement-missing">{{ requirement.text }}</span></li>
      <li v-if="view.requirements.craftedIsBindOnPickup" class="requirement muted">Bind on pickup: the character who crafts it keeps it.</li>
    </ul>
    <ul class="tree">
      <PlanTreeNode :node="plan.root" />
    </ul>
  </li>
</template>
