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
import { loadState, setStatus } from "./state.ts";
import { reportFolderError } from "./ui/folder-error.ts";
import { WOW_FOLDER } from "./wow-folder.ts";
import { usePageRedraw } from "./ui/page-redraw.ts";
import { followOtherTabs } from "./ui/other-tabs.ts";
import { refreshOnReturn } from "./ui/folder-actions.ts";
import SettingsDialog from "./components/SettingsDialog.vue";
import { createPageApp, watchPageErrors } from "./ui/page-errors.ts";

function questieItemIds(): number[] {
  return craftingAndPatternItemIds();
}

function questieQuestIds(): number[] {
  return [];
}

interface ToolPage {
  page: Component;
  mountSelector: string;
  start: () => void;
  afterFolderRead?: () => void;
  choosesScope: boolean;
}

export function startToolPage(toolPage: ToolPage): void {
  function folderRead(): void {
    if (toolPage.afterFolderRead) {
      toolPage.afterFolderRead();
    }
  }

  watchPageErrors();
  if (!window.FOREVER_RECIPES) {
    setStatus("Game data didn't load. Reload the page.", "error");
    return;
  }
  exposeForDebugging({ TSM: TSM, QUESTIE: QUESTIE });
  exposeForDebugging(plannerState);
  exposeForDebugging({ WOW_FOLDER: WOW_FOLDER, readWowFolder: readWowFolder });
  useFolderScope({ currentPriceScope: currentPriceScope, questieItemIds: questieItemIds, questieQuestIds: questieQuestIds });
  usePageRedraw(folderRead);
  exposeForDebugging({ currentPriceScope: currentPriceScope, questieItemIds: questieItemIds, questieQuestIds: questieQuestIds });
  createPageApp(SettingsDialog).mount("#settings-root");
  createPageApp(FolderTopControls, { choosesScope: toolPage.choosesScope }).mount("#crafting-top-controls");
  createPageApp(AddonNotice).mount("#addon-notice");
  enableMapPopovers();
  loadState();
  restoreAddonCharacters();
  loadCraftingList();
  toolPage.start();
  createPageApp(toolPage.page).mount(toolPage.mountSelector);
  followOtherTabs();
  refreshOnReturn();
  readWowFolder(false).then(folderRead, reportFolderError);
}
