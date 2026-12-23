import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { reactive } from "vue";

const calls = vi.hoisted(function sharedCalls() {
  return { undone: 0 };
});

const shown: { notice: string | null } = reactive({ notice: null });

vi.mock("../../web/src/ui/not-interested.ts", function notInterestedMock() {
  return {
    undoNoticeView: function view() { return shown.notice; },
    undoLastHide: function undo() { calls.undone += 1; }
  };
});

const UndoNotice = (await import("../../web/src/components/UndoNotice.vue")).default;

beforeEach(function resetCalls() {
  calls.undone = 0;
  shown.notice = null;
});

test("with nothing to undo there is no line and no button", function nothingToUndo() {
  const view = mount(UndoNotice);
  expect(view.find(".undo-notice").exists()).toBe(false);
  expect(view.find("button").exists()).toBe(false);
  expect(view.text()).toBe("");
});

test("after hiding an item a status line names it and offers Undo", async function hiddenItem() {
  shown.notice = "Hid Taran Icebreaker.";
  const view = mount(UndoNotice);
  const notice = view.find("p.undo-notice");
  expect(notice.attributes("role")).toBe("status");
  expect(notice.text()).toBe("Hid Taran Icebreaker. Undo");
  const button = notice.find("button");
  expect(button.text()).toBe("Undo");
  expect(button.classes()).toContain("link");
  expect(button.attributes("type")).toBe("button");
  expect(calls.undone).toBe(0);
  await button.trigger("click");
  expect(calls.undone).toBe(1);
});

test("after skipping a dungeon the line says its drops and quests no longer count", async function skippedDungeon() {
  shown.notice = "Skipped Zul'Farrak: its drops and quests no longer count.";
  const view = mount(UndoNotice);
  expect(view.find(".undo-notice").text()).toContain("Skipped Zul'Farrak: its drops and quests no longer count.");
  await view.find(".undo-notice button").trigger("click");
  expect(calls.undone).toBe(1);
});

test("the line appears when something is hidden and goes once it's undone or another character is selected", async function followsNotice() {
  const view = mount(UndoNotice);
  expect(view.find(".undo-notice").exists()).toBe(false);
  shown.notice = "Hid Taran Icebreaker.";
  await view.vm.$nextTick();
  expect(view.find(".undo-notice").text()).toContain("Hid Taran Icebreaker.");
  shown.notice = "Skipped Maraudon: its drops and quests no longer count.";
  await view.vm.$nextTick();
  expect(view.find(".undo-notice").text()).toContain("Skipped Maraudon");
  shown.notice = null;
  await view.vm.$nextTick();
  expect(view.find(".undo-notice").exists()).toBe(false);
});
