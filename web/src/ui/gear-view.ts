import { ref } from "vue";
import { saveSettings, state } from "../state.ts";
import { redrawPage } from "./page-redraw.ts";
import type { ChoiceGroupView } from "./play-controls.ts";

type GearList = "upgrades" | "buys";

interface GearListView {
  choices: ChoiceGroupView;
  showsBuys: boolean;
  usesOtherEnchanters: boolean;
  hint: string;
}

const shownList = ref<GearList>("upgrades");

export function showsBuys(): boolean {
  return shownList.value === "buys";
}

function listHint(): string {
  if (showsBuys()) {
    return "Click + to add one to your plan.";
  }
  return "Click one to add it to your plan.";
}

export function gearListView(): GearListView {
  return {
    choices: { choices: [{ value: "upgrades", label: "All upgrades" }, { value: "buys", label: "Buy and enchant" }], selected: shownList.value },
    showsBuys: showsBuys(),
    usesOtherEnchanters: state.settings.usesOtherEnchanters,
    hint: listHint()
  };
}

function gearListOf(value: string): GearList {
  if (value === "buys") {
    return "buys";
  }
  return "upgrades";
}

export function chooseGearList(value: string): void {
  shownList.value = gearListOf(value);
  redrawPage();
}

export function useOtherEnchanters(isUsed: boolean): void {
  state.settings.usesOtherEnchanters = isUsed;
  saveSettings();
  redrawPage();
}

export function redrawBuys(): void {
  if (showsBuys()) {
    redrawPage();
  }
}
