import { craftingItem } from "../crafting-plan.ts";
import type { Item } from "../types.ts";
import type { SearchSuggestion } from "./crafting-page.ts";
import { craftedItemTooltip } from "./item-tooltip.ts";
import type { Tooltip } from "./tooltip.ts";

function searchItemIcon(itemId: number): Item {
  return craftingItem(itemId) as unknown as Item;
}

function chosenSearchItem(chosen: SearchSuggestion | null): Item | null {
  if (chosen === null) {
    return null;
  }
  return searchItemIcon(chosen.itemId);
}

function searchIconClasses(chosenItem: Item | null): string {
  if (chosenItem !== null) {
    return "item-search-icon is-chosen";
  }
  return "item-search-icon";
}

function pointedSuggestionTooltip(showsList: boolean, pointed: number, suggestions: SearchSuggestion[]): Tooltip | null {
  if (!showsList || pointed < 0 || pointed >= suggestions.length) {
    return null;
  }
  return craftedItemTooltip(suggestions[pointed].itemId);
}

function searchOptionId(index: number): string {
  return "crafting-search-option-" + index;
}

function activeOptionId(showsList: boolean, highlighted: number): string | undefined {
  if (!showsList || highlighted < 0) {
    return undefined;
  }
  return searchOptionId(highlighted);
}

function searchOptionClasses(index: number, highlighted: number): string {
  if (index === highlighted) {
    return "item-search-option is-highlighted";
  }
  return "item-search-option";
}

interface ItemSearchState {
  chosen: SearchSuggestion | null;
  highlighted: number;
  isOpen: boolean;
  pointed: number;
}

interface SearchOptionView {
  key: number;
  id: string;
  classes: string;
  selected: boolean;
  icon: Item;
  suggestion: SearchSuggestion;
}

interface ItemSearchView {
  chosenItem: Item | null;
  iconClasses: string;
  showsList: boolean;
  activeOption: string | undefined;
  options: SearchOptionView[];
  pointedTooltip: Tooltip | null;
}

export function craftingItemSearchView(search: ItemSearchState, suggestions: SearchSuggestion[]): ItemSearchView {
  const chosenItem = chosenSearchItem(search.chosen);
  const showsList = search.isOpen && search.chosen === null && suggestions.length > 0;
  return {
    chosenItem: chosenItem,
    iconClasses: searchIconClasses(chosenItem),
    showsList: showsList,
    activeOption: activeOptionId(showsList, search.highlighted),
    options: suggestions.map(function optionOf(suggestion, index) {
      return { key: suggestion.itemId, id: searchOptionId(index), classes: searchOptionClasses(index, search.highlighted), selected: index === search.highlighted, icon: searchItemIcon(suggestion.itemId), suggestion: suggestion };
    }),
    pointedTooltip: pointedSuggestionTooltip(showsList, search.pointed, suggestions)
  };
}
