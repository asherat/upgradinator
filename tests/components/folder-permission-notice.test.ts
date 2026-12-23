import { expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { MissingDataNotice } from "../../web/src/ui/missing-data.ts";

const shown: { notice: MissingDataNotice | null } = { notice: null };
const clicks: string[] = [];

vi.mock("../../web/src/ui/missing-data.ts", function missingDataMock() {
  return {
    folderPermissionNotice: function notice() {
      return shown.notice;
    }
  };
});

vi.mock("../../web/src/ui/folder-actions.ts", function folderActionsMock() {
  return {
    refreshFolderData: function refresh() {
      clicks.push("allow");
    }
  };
});

const FolderPermissionNotice = (await import("../../web/src/components/FolderPermissionNotice.vue")).default;

test("a folder Chrome wants permission for again shows a warning whose Allow reads the folder", async function allowsFolder() {
  shown.notice = { key: "folder-permission", className: "data-notice data-notice-warning", icon: "warning", title: "Chrome asks again.", text: " Things are missing. ", linkLabel: "", linkUrl: "", linkTarget: "_blank", after: "" };
  const wrapper = mount(FolderPermissionNotice, { global: { stubs: { AppIcon: true } } });
  expect(wrapper.find("p").classes()).toEqual(["data-notice", "data-notice-warning"]);
  expect(wrapper.find("p").text()).toBe("Chrome asks again. Things are missing. Allow");
  await wrapper.find("button").trigger("click");
  expect(clicks).toEqual(["allow"]);
});

test("nothing is shown while the folder can be read", function nothingShown() {
  shown.notice = null;
  expect(mount(FolderPermissionNotice, { global: { stubs: { AppIcon: true } } }).find("p").exists()).toBe(false);
});
