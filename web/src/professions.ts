import ProfessionsPage from "./components/ProfessionsPage.vue";
import { startToolPage } from "./tool-page.ts";
import { refreshComparison } from "./ui/profession-comparison.ts";
import { keepMaterialRoutes, refreshGuideForm, startGuidePage } from "./ui/profession-page.ts";

function folderRead(): void {
  refreshGuideForm();
  keepMaterialRoutes();
  refreshComparison();
}

startToolPage({ page: ProfessionsPage, mountSelector: "#professions-page", start: startGuidePage, afterFolderRead: folderRead, choosesScope: false });
