import { expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { MissingDataNotice } from "../../web/src/ui/missing-data.ts";

const shown: { notices: MissingDataNotice[]; toolNotices: MissingDataNotice[] } = { notices: [], toolNotices: [] };

vi.mock("../../web/src/ui/missing-data.ts", function missingDataMock() {
  return {
    missingDataNotices: function notices() {
      return shown.notices;
    },
    toolPageNotices: function toolNotices() {
      return shown.toolNotices;
    }
  };
});

const MissingDataNotices = (await import("../../web/src/components/MissingDataNotices.vue")).default;

function notice(key: string, className: string, linkUrl: string): MissingDataNotice {
  return { key: key, className: className, icon: "warning", title: "Title " + key, text: " text", linkLabel: "Get it", linkUrl: linkUrl, linkTarget: "_blank", after: ", then press Refresh." };
}

test("each missing source gets a line with its title, text and a link to get it", function missingLines() {
  shown.notices = [notice("questie", "data-notice data-notice-warning", "https://example.test/questiedb"), notice("price-scope", "data-notice", "")];
  const lines = mount(MissingDataNotices, { global: { stubs: { AppIcon: true } } }).findAll("p");
  expect(lines.length).toBe(2);
  expect(lines[0].classes()).toEqual(["data-notice", "data-notice-warning"]);
  expect(lines[0].text()).toBe("Title questie textGet it, then press Refresh.");
  expect(lines[0].find("a").attributes("href")).toBe("https://example.test/questiedb");
  expect(lines[1].find("a").exists()).toBe(false);
});

test("nothing is shown when nothing is missing", function nothingMissing() {
  shown.notices = [];
  expect(mount(MissingDataNotices, { global: { stubs: { AppIcon: true } } }).find("p").exists()).toBe(false);
});

test("a tool page shows its own notices, and a link inside the planner opens in the same tab", function toolPageLines() {
  shown.notices = [notice("questie", "data-notice", "https://example.test/questiedb")];
  shown.toolNotices = [Object.assign(notice("no-character", "data-notice data-notice-warning", "index.html"), { linkTarget: undefined })];
  const lines = mount(MissingDataNotices, { props: { needsCharacter: true }, global: { stubs: { AppIcon: true } } }).findAll("p");
  expect(lines.length).toBe(1);
  expect(lines[0].find("a").attributes("href")).toBe("index.html");
  expect(lines[0].find("a").attributes("target")).toBe(undefined);
});
