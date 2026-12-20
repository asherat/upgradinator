import type { CraftLearning } from "../craft-learning.ts";

export function patternText(learning: CraftLearning | undefined): string {
  if (learning === undefined) {
    return "";
  }
  if (learning.way === "held") {
    return ", you have the pattern";
  }
  if (learning.way === "vendor") {
    return ", pattern from a vendor";
  }
  if (learning.way === "auction") {
    return ", pattern on the auction house";
  }
  if (learning.way === "favor") {
    return ", pattern for " + learning.favor + " Merchant's Favor";
  }
  if (learning.way === "quest") {
    return ", pattern from the quest " + learning.quest;
  }
  return "";
}

export function namesPattern(learning: CraftLearning | undefined): boolean {
  return patternText(learning) !== "";
}

export function learningTitle(learning: CraftLearning | undefined): string {
  if (learning === undefined || learning.price === 0) {
    return "";
  }
  return ", plus learning the recipe";
}

export function favorNote(learning: CraftLearning | undefined): string {
  if (learning === undefined || learning.way !== "favor") {
    return "";
  }
  return "+ " + learning.favor + " Favor";
}
