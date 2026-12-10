import { createApp } from "vue";
import type { Component } from "vue";
import AddonNotice from "./components/AddonNotice.vue";
import FolderTopControls from "./components/FolderTopControls.vue";
import { currentPriceScope } from "./ui/price-scope.ts";
import { loadCraftingList } from "./ui/crafting-settings.ts";
import { craftingAndPatternItemIds } from "./crafting-plan.ts";
import { exposeForDebugging } from "./legacy.ts";
import { QUESTIE } from "./questie.ts";
import { TSM } from "./tsm.ts";
import { readWowFolder, useFolderScope } from "./folder-data.ts";
import { enableMapPopovers } from "./ui/map-popover.ts";
import * as plannerState from "./state.ts";
import { restoreAddonCharacters } from "./addon.ts";
import { loadState } from "./state.ts";
import { reportFolderError } from "./ui/folder-error.ts";
import { WOW_FOLDER } from "./wow-folder.ts";
import { usePageRedraw } from "./ui/page-redraw.ts";
import { followOtherTabs } from "./ui/other-tabs.ts";
import SettingsDialog from "./components/SettingsDialog.vue";

function questieItemIds(): number[] {
  return craftingAndPatternItemIds();
}

function questieQuestIds(): number[] {
  return [];
}

export function startToolPage(page: Component, mountSelector: string, startPage: () => void, afterFolderRead?: () => void): void {
  function folderRead(): void {
    if (afterFolderRead) {
      afterFolderRead();
    }
  }

  exposeForDebugging({ TSM: TSM, QUESTIE: QUESTIE });
  exposeForDebugging(plannerState);
  exposeForDebugging({ WOW_FOLDER: WOW_FOLDER, readWowFolder: readWowFolder });
  useFolderScope({ currentPriceScope: currentPriceScope, questieItemIds: questieItemIds, questieQuestIds: questieQuestIds });
  usePageRedraw(folderRead);
  exposeForDebugging({ currentPriceScope: currentPriceScope, questieItemIds: questieItemIds, questieQuestIds: questieQuestIds });
  enableMapPopovers();
  loadState();
  restoreAddonCharacters();
  loadCraftingList();
  startPage();
  createApp(page).mount(mountSelector);
  createApp(FolderTopControls).mount("#crafting-top-controls");
  createApp(AddonNotice).mount("#addon-notice");
  createApp(SettingsDialog).mount("#settings-root");
  followOtherTabs();
  readWowFolder(false).then(folderRead).catch(reportFolderError);
}
