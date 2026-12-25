import { afterEach, expect, test, vi } from "vitest";
import { followTopBarHeight } from "../../web/src/ui/top-bar-height.ts";

afterEach(function restore() {
  document.body.replaceChildren();
  document.documentElement.removeAttribute("style");
  vi.unstubAllGlobals();
});

test("the styles know the top bar's height, also after a longer message makes it taller", function keepsHeight() {
  const watched: { element: Element | null; resized: () => void } = { element: null, resized: function unset() { return; } };
  vi.stubGlobal("ResizeObserver", function FakeObserver(resized: () => void) {
    watched.resized = resized;
    return { observe: function observe(element: Element) { watched.element = element; } };
  });
  const topBar = document.createElement("header");
  topBar.className = "topbar";
  document.body.append(topBar);
  followTopBarHeight();
  expect(watched.element).toBe(topBar);
  for (const height of [58, 143]) {
    Object.defineProperty(topBar, "offsetHeight", { value: height, configurable: true });
    watched.resized();
    expect(document.documentElement.style.getPropertyValue("--topbar-height")).toBe(height + "px");
  }
});
