import { SETUP_ADDONS, readWowFolder } from "../folder-data.ts";
import { keptAddonCharacters } from "../addon.ts";
import { redrawPage } from "./page-redraw.ts";
import { selectedPlayer, state } from "../state.ts";
import { FOLDER_REFUSALS, canReadFolders } from "./folder-picker.ts";
import { reportFolderError } from "./folder-error.ts";
import { pickFolderAndRead } from "./folder-actions.ts";

type SetupStepState = "done" | "now" | "later";
type SetupStepKey = "folder" | "addon" | "save";

interface SetupStep {
  key: SetupStepKey;
  number: number;
  isDone: boolean;
  classes: string;
  note: string;
  showsConnect: boolean;
  showsCheckAgain: boolean;
}

interface SetupView {
  readsFolders: boolean;
  steps: SetupStep[];
}

function isFolderDone(): boolean {
  return state.wowFolderConnected && state.folderCheck !== null && state.folderCheck.isGameFolder;
}

function installedSetupAddons(): string[] {
  if (state.folderCheck === null) {
    return [];
  }
  return state.folderCheck.addons;
}

function missingSetupAddons(): string[] {
  const installed = installedSetupAddons();
  return SETUP_ADDONS.filter(function isMissing(addonName) {
    return installed.indexOf(addonName) === -1;
  });
}

function savedCharacterCount(): number {
  return keptAddonCharacters().length;
}

function isStepDone(key: SetupStepKey): boolean {
  if (key === "folder") {
    return isFolderDone();
  }
  if (key === "addon") {
    return isFolderDone() && missingSetupAddons().length === 0;
  }
  return savedCharacterCount() > 0;
}

function folderNote(stepState: SetupStepState): string {
  if (stepState === "done") {
    return "Connected";
  }
  if (state.folderCheck !== null && !state.folderCheck.isGameFolder) {
    return FOLDER_REFUSALS["wrong-folder"];
  }
  return "Pick the World of Warcraft folder.";
}

function addonNote(stepState: SetupStepState): string {
  if (stepState === "done") {
    return "Found " + SETUP_ADDONS.join(" and ");
  }
  if (stepState === "later") {
    return "";
  }
  const installed = installedSetupAddons();
  if (installed.length === 0) {
    return "Not in your AddOns folder yet.";
  }
  return "Found " + installed.join(" and ") + ", not " + missingSetupAddons().join(" and ") + " yet.";
}

function saveNote(stepState: SetupStepState): string {
  if (stepState === "done") {
    if (savedCharacterCount() === 1) {
      return "Found 1 character";
    }
    return "Found " + savedCharacterCount() + " characters";
  }
  if (stepState === "later") {
    return "";
  }
  return "No save yet. WoW writes it on /reload or log out.";
}

function stepNote(key: SetupStepKey, stepState: SetupStepState): string {
  if (key === "folder") {
    return folderNote(stepState);
  }
  if (key === "addon") {
    return addonNote(stepState);
  }
  return saveNote(stepState);
}

const STEP_KEYS: SetupStepKey[] = ["folder", "addon", "save"];

export function setupStepsView(): SetupView {
  let currentFound = false;
  const steps = STEP_KEYS.map(function stepOf(key, index): SetupStep {
    let stepState: SetupStepState = "later";
    if (isStepDone(key)) {
      stepState = "done";
    } else if (!currentFound) {
      stepState = "now";
      currentFound = true;
    }
    const isNow = stepState === "now";
    return {
      key: key,
      number: index + 1,
      isDone: stepState === "done",
      classes: "setup-step setup-step-" + stepState,
      note: stepNote(key, stepState),
      showsConnect: isNow && key === "folder",
      showsCheckAgain: isNow && key !== "folder"
    };
  });
  return { readsFolders: canReadFolders(), steps: steps };
}

export async function connectSetupFolder(): Promise<void> {
  await readWowFolder(true).catch(reportFolderError);
  if (isFolderDone()) {
    redrawPage();
    return;
  }
  await pickFolderAndRead();
}

export function checkSetupAgain(): Promise<void> {
  return readWowFolder(true).then(redrawPage).catch(reportFolderError);
}

export function isSetupShown(): boolean {
  return selectedPlayer() === null;
}

function isSetupOpen(): boolean {
  return state.wowFolderConnected && isSetupShown();
}

const returnCheck = { isRunning: false };

function finishReturnCheck(): void {
  returnCheck.isRunning = false;
}

function checkOnReturn(): void {
  if (returnCheck.isRunning || document.visibilityState !== "visible" || !isSetupOpen()) {
    return;
  }
  returnCheck.isRunning = true;
  readWowFolder(false).then(redrawPage).catch(reportFolderError).finally(finishReturnCheck);
}

export function recheckSetupOnReturn(): void {
  document.addEventListener("visibilitychange", checkOnReturn);
  window.addEventListener("focus", checkOnReturn);
}
