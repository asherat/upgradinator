import { expect, test, vi } from "vitest";

const shared = vi.hoisted(function sharedCalls() {
  const log: string[] = [];
  const page: { afterFolderRead?: () => void } = {};
  return { log: log, page: page };
});

vi.mock("../../web/src/components/ProfessionsPage.vue", function pageMock() {
  return { default: {} };
});
vi.mock("../../web/src/tool-page.ts", function toolPageMock() {
  return { startToolPage: function start(toolPage: object) { Object.assign(shared.page, toolPage); } };
});
vi.mock("../../web/src/ui/profession-page.ts", function professionPageMock() {
  return {
    keepMaterialRoutes: function keep() { shared.log.push("keepMaterialRoutes"); },
    refreshGuideForm: function refreshForm() { shared.log.push("refreshGuideForm"); },
    startGuidePage: function start() { shared.log.push("startGuidePage"); }
  };
});
vi.mock("../../web/src/ui/profession-comparison.ts", function comparisonMock() {
  return { refreshComparison: function refresh() { shared.log.push("refreshComparison"); } };
});

await import("../../web/src/professions.ts");

test("after a folder read the open profession comparison is worked out again, since it says today's prices", function refreshesComparison() {
  shared.page.afterFolderRead?.();
  expect(shared.log).toEqual(["refreshGuideForm", "keepMaterialRoutes", "refreshComparison"]);
});
