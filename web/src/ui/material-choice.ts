import type { ChoosableMode, MaterialSource } from "../crafting-plan.ts";
import { ICON_PATHS } from "./icons.ts";

const CHOICE_LABELS: Record<ChoosableMode, string> = { own: "Have", vendor: "Vendor", ah: "AH", craft: "Craft" };
const CHOICE_ICON_PATHS: Record<ChoosableMode, string> = {
  own: ICON_PATHS.owned,
  vendor: ICON_PATHS.vendor,
  ah: ICON_PATHS.auction,
  craft: ICON_PATHS.craft
};

export interface MaterialChoice {
  mode: ChoosableMode;
  label: string;
  iconPath: string;
  pressed: boolean;
  classes: string;
  showsMoney: boolean;
  copper: number;
  text: string;
}

export interface ChoiceFacts {
  mode: ChoosableMode;
  pressed: boolean;
  recommended: boolean;
  crafter: string | null;
}

function choiceLabel(facts: ChoiceFacts): string {
  if (facts.crafter === null) {
    return CHOICE_LABELS[facts.mode] + " ";
  }
  return CHOICE_LABELS[facts.mode] + " · " + facts.crafter + " ";
}

function choiceClasses(facts: ChoiceFacts): string {
  if (facts.recommended) {
    return "mode-button mode-button-recommended";
  }
  return "mode-button";
}

function emptyChoice(facts: ChoiceFacts): MaterialChoice {
  return { mode: facts.mode, label: choiceLabel(facts), iconPath: CHOICE_ICON_PATHS[facts.mode], pressed: facts.pressed, classes: choiceClasses(facts), showsMoney: false, copper: 0, text: "" };
}

export function pricedChoice(facts: ChoiceFacts, total: number | null): MaterialChoice {
  const choice = emptyChoice(facts);
  if (total === null) {
    choice.text = "?";
  } else {
    choice.showsMoney = true;
    choice.copper = total;
  }
  return choice;
}

export function countedChoice(facts: ChoiceFacts, count: number): MaterialChoice {
  const choice = emptyChoice(facts);
  choice.text = String(count);
  return choice;
}

export function isMaterialSource(mode: ChoosableMode): mode is MaterialSource {
  return mode !== "own";
}
