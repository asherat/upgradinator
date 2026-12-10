import ProfessionsPage from "./components/ProfessionsPage.vue";
import { startToolPage } from "./tool-page.ts";
import { refreshGuideForm, startGuidePage } from "./ui/profession-page.ts";

startToolPage({ page: ProfessionsPage, mountSelector: "#professions-page", start: startGuidePage, afterFolderRead: refreshGuideForm, choosesScope: false });
