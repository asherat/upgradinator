import { ref } from "vue";
import "../legacy.ts";
import { folderReadsDone, forgetFolderData, hasChangedAddonSave, hasPricesOfAnotherScope, isFolderBeingRead, leaveOutHiddenCharacters, readWowFolder } from "../folder-data.ts";
import { setStatus, state } from "../state.ts";
import { WOW_FOLDER } from "../wow-folder.ts";
import { FOLDER_REFUSALS, isWrongFolder, pickWowFolder } from "./folder-picker.ts";
import { redrawPage } from "./page-redraw.ts";
import { reportFolderError } from "./folder-error.ts";

export const isReading = ref(false);

interface FolderPage {
  afterRefresh: () => void;
  afterQuietRead: () => void;
  showsSetup: () => boolean;
}

function showPricesUpdated(): void {
  redrawPage();
  if (!state.wowFolderConnected) {
    setStatus("", "info");
  } else if (isWrongFolder()) {
    setStatus(FOLDER_REFUSALS["wrong-folder"], "error");
  } else {
    setStatus("Prices and bags updated.", "success");
  }
}

function hasNoSetup(): boolean {
  return false;
}

const folderPage: FolderPage = { afterRefresh: showPricesUpdated, afterQuietRead: redrawPage, showsSetup: hasNoSetup };

export function useFolderPage(page: FolderPage): void {
  folderPage.afterRefresh = page.afterRefresh;
  folderPage.afterQuietRead = page.afterQuietRead;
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

export function readFolderQuietly(): Promise<void> {
  return readWowFolder(false).then(folderPage.afterQuietRead, reportFolderError);
}

export function dropPricesOfAnotherScope(): void {
  if (hasPricesOfAnotherScope()) {
    state.tsm = null;
    readFolderQuietly();
  }
}

export function followCharacterChange(): void {
  leaveOutHiddenCharacters();
  dropPricesOfAnotherScope();
}

export async function refreshFolderData(): Promise<void> {
  if (isReading.value) {
    return;
  }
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

const folderWork: { picks: number; disconnect: Promise<void> | null; returnCheck: Promise<void> | null } = { picks: 0, disconnect: null, returnCheck: null };

async function disconnectDone(): Promise<void> {
  if (folderWork.disconnect !== null) {
    await folderWork.disconnect;
  }
}

async function returnCheckDone(): Promise<void> {
  if (folderWork.returnCheck !== null) {
    await folderWork.returnCheck;
  }
}

async function otherFolderWorkDone(): Promise<void> {
  await returnCheckDone();
  await folderReadsDone();
}

export async function pickFolderAndRead(): Promise<void> {
  folderWork.picks += 1;
  try {
    const refusal = await pickWowFolder(disconnectDone);
    if (refusal === null) {
      await otherFolderWorkDone();
      await refreshFolderData();
    } else if (!folderPage.showsSetup()) {
      setStatus(FOLDER_REFUSALS[refusal], "error");
    }
  } catch (error) {
    if ((error as Error).name !== "AbortError") {
      setStatus((error as Error).message, "error");
    }
  } finally {
    folderWork.picks -= 1;
  }
}

export async function connectFolder(): Promise<void> {
  if (state.folderNeedsPermission) {
    await refreshFolderData();
    return;
  }
  await pickFolderAndRead();
}

function canStartRead(): boolean {
  if (isReading.value || isFolderBeingRead() || folderWork.picks > 0 || folderWork.disconnect !== null) {
    return false;
  }
  return state.wowFolderConnected && !state.folderNeedsPermission;
}

function isWorthCheckingOnReturn(): boolean {
  return document.visibilityState === "visible" && folderWork.returnCheck === null && canStartRead() && !folderPage.showsSetup();
}

async function refreshIfSaveChanged(): Promise<void> {
  if (await hasChangedAddonSave() && canStartRead()) {
    await refreshFolderData();
  }
}

function finishReturnCheck(): void {
  folderWork.returnCheck = null;
}

function checkOnReturn(): void {
  if (!isWorthCheckingOnReturn()) {
    return;
  }
  folderWork.returnCheck = refreshIfSaveChanged().catch(reportFolderError).finally(finishReturnCheck);
}

export function refreshOnReturn(): void {
  document.addEventListener("visibilitychange", checkOnReturn);
  window.addEventListener("focus", checkOnReturn);
}

async function disconnectAfterOtherWork(): Promise<void> {
  await returnCheckDone();
  try {
    await WOW_FOLDER.forgetHandle(WOW_FOLDER.folderKey);
  } finally {
    await folderReadsDone();
  }
  forgetFolderData();
  setStatus("WoW folder disconnected.", "info");
  redrawPage();
}

function reportDisconnectFailed(): void {
  setStatus("Could not disconnect the WoW folder.", "error");
}

function finishDisconnect(): void {
  folderWork.disconnect = null;
}

export function disconnectFolder(): Promise<void> {
  if (folderWork.disconnect === null) {
    folderWork.disconnect = disconnectAfterOtherWork().catch(reportDisconnectFailed).finally(finishDisconnect);
  }
  return folderWork.disconnect;
}
