import { reactive } from "vue";
import { saveSettings, state, takeUnseenSettings } from "../state.ts";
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

function leavesWhileWaiting(): Promise<boolean> {
  return new Promise(function waitForSaves(resolve) {
    function leave(): void {
      takeUnseenSettings();
      resolve(true);
    }
    window.addEventListener("pagehide", leave, { once: true });
    setTimeout(function stay() {
      window.removeEventListener("pagehide", leave);
      resolve(false);
    }, OTHER_TAB_SAVES_MS);
  });
}

export async function otherTabsSaved(): Promise<boolean> {
  let settings: Settings | null = null;
  let isLeaving = false;
  while (!isLeaving && settings !== state.settings) {
    settings = state.settings;
    isLeaving = await leavesWhileWaiting();
  }
  return isLeaving;
}

export async function saveAfterPlanning(): Promise<void> {
  let isLeaving = false;
  while (planning.busy && !isLeaving) {
    isLeaving = await otherTabsSaved();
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
