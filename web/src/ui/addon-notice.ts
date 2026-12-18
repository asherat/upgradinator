import { NEWEST_ADDON_VERSION, isOlderVersion } from "../addon.ts";
import { state } from "../state.ts";
import { ADDON_DOWNLOAD_URL } from "./portrait.ts";

interface AddonUpdate {
  versions: string;
  downloadUrl: string;
}

export interface AddonNoticeView {
  update: AddonUpdate | null;
  unreadableSave: boolean;
}

function versionsText(installed: string): string {
  if (installed === "") {
    return "(the newest is " + NEWEST_ADDON_VERSION + ")";
  }
  return "(" + installed + "; the newest is " + NEWEST_ADDON_VERSION + ")";
}

function addonUpdate(): AddonUpdate | null {
  const installed = state.addonVersion;
  if (installed === null || !isOlderVersion(installed, NEWEST_ADDON_VERSION)) {
    return null;
  }
  return { versions: versionsText(installed), downloadUrl: ADDON_DOWNLOAD_URL };
}

export function addonNoticeView(): AddonNoticeView {
  return { update: addonUpdate(), unreadableSave: state.unreadableSave };
}
