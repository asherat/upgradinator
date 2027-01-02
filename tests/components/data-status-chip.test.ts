import { expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { reactive } from "vue";
import type { DataStatusView } from "../../web/src/ui/missing-data.ts";

const shown: DataStatusView = reactive({ text: "", isChip: false, isStale: false });

vi.mock("../../web/src/ui/missing-data.ts", function missingDataMock() {
  return {
    dataStatusView: function view() {
      return { text: shown.text, isChip: shown.isChip, isStale: shown.isStale };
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
  expect(chip.classes()).not.toContain("is-stale");
});

test("old prices keep the chip's words and take the warning colour", function stalePriceChip() {
  shown.text = "Prices from 12 Dec, 14:02";
  shown.isChip = true;
  shown.isStale = true;
  const chip = mount(DataStatusChip).find(".data-chip");
  expect(chip.text()).toBe("Prices from 12 Dec, 14:02");
  expect(chip.classes()).toContain("is-stale");
  shown.isStale = false;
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

test("the gear page shows only the price date, since its setup and notices say what's missing", function chipOnly() {
  shown.text = "Connect your WoW folder for prices, vendor info and your characters' materials.";
  shown.isChip = false;
  expect(mount(DataStatusChip, { props: { chipOnly: true } }).text()).toBe("");
  shown.text = "Prices from 18 Dec, 14:02";
  shown.isChip = true;
  expect(mount(DataStatusChip, { props: { chipOnly: true } }).text()).toBe("Prices from 18 Dec, 14:02");
});
