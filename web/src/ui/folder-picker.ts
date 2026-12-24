import "../legacy.ts";
import { state } from "../state.ts";
import { WOW_FOLDER } from "../wow-folder.ts";

export type FolderRefusal = "no-picker" | "wrong-folder";

export const FOLDER_REFUSALS: Record<FolderRefusal, string> = {
  "no-picker": "This browser can't read folders. Use Chrome or Edge.",
  "wrong-folder": "That isn't the World of Warcraft folder. Pick the one that holds _forever_."
};

export function isWrongFolder(): boolean {
  return state.folderCheck !== null && !state.folderCheck.isGameFolder;
}

export function canReadFolders(): boolean {
  return typeof window.showDirectoryPicker === "function";
}

export async function pickWowFolder(waitBeforeStoring: () => Promise<void>): Promise<FolderRefusal | null> {
  if (!window.showDirectoryPicker) {
    return "no-picker";
  }
  const folder = await window.showDirectoryPicker({ id: "wow-folder", mode: "read" });
  if (!(await WOW_FOLDER.isGameFolder(folder))) {
    state.folderCheck = { isGameFolder: false, addons: [] };
    return "wrong-folder";
  }
  await waitBeforeStoring();
  await WOW_FOLDER.storeHandle(WOW_FOLDER.folderKey, folder);
  return null;
}
