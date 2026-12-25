<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import "../legacy.ts";
import { addByName, addItem, searchSuggestions } from "../ui/crafting-page.ts";
import type { SearchSuggestion } from "../ui/crafting-page.ts";
import { craftingItemSearchView } from "../ui/crafting-item-search.ts";
import { loadItemData } from "../ui/item-data.ts";
import AppIcon from "./AppIcon.vue";
import ComparisonTooltip from "./ComparisonTooltip.vue";
import ItemIcon from "./ItemIcon.vue";

const text = ref("");
const quantity = ref("1");
const chosen = ref<SearchSuggestion | null>(null);
const highlighted = ref(-1);
const isOpen = ref(false);
const pointed = ref(-1);
const mouseLeads = ref(false);

const suggestions = computed(function suggestionList() {
  return searchSuggestions(text.value);
});

const view = computed(function searchView() {
  return craftingItemSearchView({ chosen: chosen.value, highlighted: highlighted.value, isOpen: isOpen.value, pointed: pointed.value }, suggestions.value);
});

function typed(event: Event): void {
  text.value = (event.target as HTMLInputElement).value;
  chosen.value = null;
  highlighted.value = -1;
  pointed.value = -1;
  isOpen.value = true;
}

function pointAt(index: number): void {
  pointed.value = index;
  loadItemData();
}

function leadWithMouse(): void {
  mouseLeads.value = true;
}

function entered(index: number): void {
  if (mouseLeads.value) {
    pointAt(index);
  }
}

function choose(suggestion: SearchSuggestion): void {
  chosen.value = suggestion;
  text.value = suggestion.name;
  isOpen.value = false;
}

function reset(): void {
  text.value = "";
  chosen.value = null;
  highlighted.value = -1;
  isOpen.value = false;
}

function add(): void {
  if (chosen.value !== null) {
    addItem(chosen.value.itemId, String(quantity.value));
    reset();
    return;
  }
  if (addByName(text.value, String(quantity.value))) {
    reset();
  }
}

function showHighlighted(): void {
  document.getElementById(view.value.activeOption || "")?.scrollIntoView({ block: "nearest" });
}

function moveHighlight(step: number): void {
  if (suggestions.value.length === 0) {
    return;
  }
  isOpen.value = true;
  mouseLeads.value = false;
  highlighted.value = Math.min(suggestions.value.length - 1, Math.max(0, highlighted.value + step));
  pointAt(highlighted.value);
  nextTick(showHighlighted);
}

function keyPressed(event: KeyboardEvent): void {
  if (event.key === "ArrowDown") {
    event.preventDefault();
    moveHighlight(1);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    moveHighlight(-1);
  } else if (event.key === "Escape") {
    isOpen.value = false;
  } else if (event.key === "Enter") {
    event.preventDefault();
    if (view.value.showsList && highlighted.value >= 0) {
      choose(suggestions.value[highlighted.value]);
    }
    add();
  }
}

function closed(): void {
  isOpen.value = false;
}
</script>

<template>
  <div class="item-search">
    <span :class="view.iconClasses"><ItemIcon v-if="view.chosenItem" :item="view.chosenItem" size="icon-small" /><AppIcon v-else name="search" /></span>
    <div class="item-search-field">
      <input id="crafting-search" :value="text" type="text" role="combobox" aria-autocomplete="list" aria-controls="crafting-search-list" :aria-expanded="view.showsList" :aria-activedescendant="view.activeOption" placeholder="Type an item name" autocomplete="off" @input="typed" @keydown="keyPressed" @blur="closed">
      <ul v-if="view.showsList" id="crafting-search-list" class="item-search-list" role="listbox" aria-label="Craftable items" @mousemove="leadWithMouse" @wheel.passive="leadWithMouse">
        <li v-for="(option, index) in view.options" :id="option.id" :key="option.key" :class="option.classes" role="option" :aria-selected="option.selected" @mouseenter="entered(index)" @mousemove="pointAt(index)" @mousedown.prevent="choose(option.suggestion)">
          <ItemIcon :item="option.icon" size="icon-tiny" />
          <span :class="option.suggestion.qualityClass">{{ option.suggestion.before }}<b>{{ option.suggestion.match }}</b>{{ option.suggestion.after }}</span>
          <span class="item-search-profession">{{ option.suggestion.professions }}</span>
        </li>
      </ul>
      <div v-if="view.pointedTooltip" class="item-search-tooltip" aria-hidden="true"><ComparisonTooltip :tooltip="view.pointedTooltip" extra-class="tooltip-comparison" /></div>
    </div>
    <input id="crafting-search-quantity" v-model="quantity" type="number" min="1" aria-label="Quantity">
    <button id="crafting-add-button" type="button" class="primary" @click="add">Add</button>
  </div>
</template>
