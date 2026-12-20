import ProfessionsPage from "./components/ProfessionsPage.vue";
import { startToolPage } from "./tool-page.ts";
import { keepMaterialRoutes, refreshGuideForm, startGuidePage } from "./ui/profession-page.ts";

function folderRead(): void {
  refreshGuideForm();
  keepMaterialRoutes();
}

startToolPage({ page: ProfessionsPage, mountSelector: "#professions-page", start: startGuidePage, afterFolderRead: folderRead, choosesScope: false });
