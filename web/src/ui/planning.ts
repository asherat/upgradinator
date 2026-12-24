import { reactive } from "vue";
import { saveSettings, state } from "../state.ts";
import type { Settings } from "../types.ts";

export const MAKING_PLAN_LABEL = "Making the plan…";

export const planning = reactive({ busy: false, key: "" });

export function planningLabel(key: string, label: string): string {
  if (planning.key === key) {
    return MAKING_PLAN_LABEL;
  }
  return label;
}

function nextPaint(): Promise<void> {
  return new Promise(function waitForPaint(resolve) {
    requestAnimationFrame(function afterFrame() {
      setTimeout(resolve, 0);
    });
  });
}

const OTHER_TAB_SAVES_MS = 50;

function shortWait(): Promise<void> {
  return new Promise(function waitForSaves(resolve) {
    setTimeout(resolve, OTHER_TAB_SAVES_MS);
  });
}

export async function otherTabsSaved(): Promise<void> {
  let settings: Settings | null = null;
  while (settings !== state.settings) {
    settings = state.settings;
    await shortWait();
  }
}

export async function saveAfterPlanning(): Promise<void> {
  while (planning.busy) {
    await otherTabsSaved();
  }
  saveSettings();
}

export async function whilePlanning(key: string, action: () => void | Promise<void>): Promise<void> {
  if (planning.busy) {
    return;
  }
  planning.busy = true;
  planning.key = key;
  try {
    await nextPaint();
    await action();
  } finally {
    planning.busy = false;
    planning.key = "";
  }
}
