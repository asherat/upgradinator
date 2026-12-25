import { beforeEach, expect, test, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import ShoppingCopyButtons from "../../web/src/components/ShoppingCopyButtons.vue";
import type { ExportLine } from "../../web/src/ui/shopping-export.ts";

const LINEN: ExportLine = { itemId: 2589, quantity: 5, fromVendor: false };
const WOOL: ExportLine = { itemId: 2592, quantity: 2, fromVendor: false };
const THREAD: ExportLine = { itemId: 2320, quantity: 3, fromVendor: true };

const writeText = vi.fn();

beforeEach(function resetPage() {
  document.body.innerHTML = "<p id=\"status-line\"></p>";
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: writeText } });
});

async function statusAfterCopy(lines: ExportLine[]): Promise<string> {
  await mount(ShoppingCopyButtons, { props: { listName: "Tailoring", lines: lines } }).find("button").trigger("click");
  await flushPromises();
  return document.getElementById("status-line")?.textContent || "";
}

test("copying says how many items the list holds, one in the singular", async function countsItems() {
  expect(await statusAfterCopy([LINEN, WOOL, THREAD])).toMatch(/^Copied 2 items\. /);
  expect(await statusAfterCopy([LINEN, THREAD])).toMatch(/^Copied 1 item\. /);
  expect(writeText).toHaveBeenLastCalledWith("i:2589/x5");
});

test("a list with only vendor items leaves the clipboard alone and says so", async function onlyVendorItems() {
  expect(await statusAfterCopy([THREAD])).toBe("Only vendor items are left to buy.");
  expect(writeText).not.toHaveBeenCalled();
});
