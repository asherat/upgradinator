import { ref } from "vue";
import "../legacy.ts";
import { folderReadsDone, forgetFolderData, hasNewerAddonSave, isFolderBeingRead, readWowFolder } from "../folder-data.ts";
import { setStatus, state } from "../state.ts";
import { WOW_FOLDER } from "../wow-folder.ts";
import { FOLDER_REFUSALS, pickWowFolder } from "./folder-picker.ts";
import { redrawPage } from "./page-redraw.ts";
import { reportFolderError } from "./folder-error.ts";

export const isReading = ref(false);

interface FolderPage {
  afterRefresh: () => void;
  showsSetup: () => boolean;
}

function showPricesUpdated(): void {
  redrawPage();
  if (state.wowFolderConnected) {
    setStatus("Prices and bags updated.", "success");
  } else {
    setStatus("", "info");
  }
}

function hasNoSetup(): boolean {
  return false;
}

const folderPage: FolderPage = { afterRefresh: showPricesUpdated, showsSetup: hasNoSetup };

export function useFolderPage(page: FolderPage): void {
  folderPage.afterRefresh = page.afterRefresh;
  folderPage.showsSetup = page.showsSetup;
}

async function readFolderReportingErrors(): Promise<boolean> {
  try {
    await readWowFolder(true);
    return true;
  } catch (error) {
    reportFolderError(error as Error);
    return false;
  }
}

export async function refreshFolderData(): Promise<void> {
  isReading.value = true;
  try {
    setStatus("Reading your WoW folder…", "info");
    if (await readFolderReportingErrors()) {
      folderPage.afterRefresh();
    }
  } catch (error) {
    setStatus((error as Error).message, "error");
  } finally {
    isReading.value = false;
  }
}

const folderPick = { isRunning: false };

export async function pickFolderAndRead(): Promise<void> {
  folderPick.isRunning = true;
  try {
    const refusal = await pickWowFolder();
    if (refusal === null) {
      await refreshFolderData();
    } else if (!folderPage.showsSetup()) {
      setStatus(FOLDER_REFUSALS[refusal], "error");
    }
  } catch (error) {
    if ((error as Error).name !== "AbortError") {
      setStatus((error as Error).message, "error");
    }
  } finally {
    folderPick.isRunning = false;
  }
}

export async function connectFolder(): Promise<void> {
  if (state.folderNeedsPermission) {
    await refreshFolderData();
    return;
  }
  await pickFolderAndRead();
}

const returnCheck: { current: Promise<void> | null } = { current: null };

function canStartRead(): boolean {
  return !isReading.value && !isFolderBeingRead() && !folderPick.isRunning && state.wowFolderConnected && !state.folderNeedsPermission;
}

function isWorthCheckingOnReturn(): boolean {
  return document.visibilityState === "visible" && returnCheck.current === null && canStartRead() && !folderPage.showsSetup();
}

async function refreshIfSaveChanged(): Promise<void> {
  if (await hasNewerAddonSave() && canStartRead()) {
    await refreshFolderData();
  }
}

function finishReturnCheck(): void {
  returnCheck.current = null;
}

function checkOnReturn(): void {
  if (!isWorthCheckingOnReturn()) {
    return;
  }
  returnCheck.current = refreshIfSaveChanged().catch(reportFolderError).finally(finishReturnCheck);
}

async function returnCheckDone(): Promise<void> {
  if (returnCheck.current !== null) {
    await returnCheck.current;
  }
}

export function refreshOnReturn(): void {
  document.addEventListener("visibilitychange", checkOnReturn);
  window.addEventListener("focus", checkOnReturn);
}

export async function disconnectFolder(): Promise<void> {
  await returnCheckDone();
  await folderReadsDone();
  await WOW_FOLDER.forgetHandle(WOW_FOLDER.folderKey);
  forgetFolderData();
  setStatus("WoW folder disconnected.", "info");
  redrawPage();
}
