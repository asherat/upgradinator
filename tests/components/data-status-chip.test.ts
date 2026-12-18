import { expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { reactive } from "vue";
import type { DataStatusView } from "../../web/src/ui/missing-data.ts";

const shown: DataStatusView = reactive({ text: "", isChip: false });

vi.mock("../../web/src/ui/missing-data.ts", function missingDataMock() {
  return {
    dataStatusView: function view() {
      return { text: shown.text, isChip: shown.isChip };
    }
  };
});

const DataStatusChip = (await import("../../web/src/components/DataStatusChip.vue")).default;

test("prices show as a chip with their date and no hover", function priceChip() {
  shown.text = "Prices from 18 Dec, 14:02";
  shown.isChip = true;
  const chip = mount(DataStatusChip).find(".data-chip");
  expect(chip.text()).toBe("Prices from 18 Dec, 14:02");
  expect(chip.attributes("title")).toBeUndefined();
});

test("without a folder it asks for one in a muted line, and with prices missing it shows nothing", async function problemStates() {
  shown.text = "Connect your WoW folder for prices, vendor info and your characters' materials.";
  shown.isChip = false;
  const view = mount(DataStatusChip);
  expect(view.find(".data-chip").exists()).toBe(false);
  expect(view.find("p.muted").text()).toBe("Connect your WoW folder for prices, vendor info and your characters' materials.");
  shown.text = "";
  await view.vm.$nextTick();
  expect(view.find("p").exists()).toBe(false);
});
