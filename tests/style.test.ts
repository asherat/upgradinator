import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

interface StyleRule {
  media: string;
  selectors: string[];
  declarations: Map<string, string>;
}

const STYLESHEET = fs.readFileSync(new URL("../web/public/style.css", import.meta.url), "utf8");
const DARK_THEME = "@media (prefers-color-scheme: dark)";
const TEXT_COLOURS = /^--(fg|muted|accent|error|success|gain-\w+|quality-\w+|tier-\w+|class-\w+)$/;
const BACKGROUNDS = ["--bg", "--surface", "--surface-raised"];
const READABLE_CONTRAST = 4.5;

function declarationsIn(text: string): Map<string, string> {
  const declarations = new Map<string, string>();
  for (const line of text.split(";")) {
    const colon = line.indexOf(":");
    if (colon !== -1) {
      declarations.set(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
    }
  }
  return declarations;
}

function trimmed(text: string): string {
  return text.trim();
}

function styleRules(): StyleRule[] {
  const rules: StyleRule[] = [];
  let media = "";
  let selectors: string[] = [];
  for (const [, text, brace] of STYLESHEET.matchAll(/([^{}]*)([{}])/g)) {
    if (brace === "}" && selectors.length > 0) {
      rules.push({ media: media, selectors: selectors, declarations: declarationsIn(text) });
      selectors = [];
    } else if (brace === "}") {
      media = "";
    } else if (text.trim().startsWith("@")) {
      media = text.trim();
    } else {
      selectors = text.split(",").map(trimmed);
    }
  }
  return rules;
}

const RULES = styleRules();

function declared(selector: string, property: string, media = ""): string | undefined {
  let value: string | undefined;
  for (const rule of RULES) {
    if (rule.media === media && rule.selectors.includes(selector)) {
      value = rule.declarations.get(property) ?? value;
    }
  }
  return value;
}

function themeColours(media: string): Map<string, string> {
  const colours = new Map<string, string>();
  for (const rule of RULES) {
    if (rule.selectors.includes(":root") && (rule.media === "" || rule.media === media)) {
      for (const [name, value] of rule.declarations) {
        colours.set(name, value);
      }
    }
  }
  return colours;
}

function channelLight(hexadecimal: string): number {
  const value = parseInt(hexadecimal, 16) / 255;
  if (value <= 0.04045) {
    return value / 12.92;
  }
  return Math.pow((value + 0.055) / 1.055, 2.4);
}

function luminance(colour: string): number {
  return 0.2126 * channelLight(colour.slice(1, 3)) + 0.7152 * channelLight(colour.slice(3, 5)) + 0.0722 * channelLight(colour.slice(5, 7));
}

function contrast(first: string, second: string): number {
  const lights = [luminance(first), luminance(second)];
  return (Math.max(...lights) + 0.05) / (Math.min(...lights) + 0.05);
}

function assertReadable(theme: Map<string, string>, text: string, background: string, themeName: string): void {
  const found = contrast(theme.get(text) as string, theme.get(background) as string);
  assert.ok(found >= READABLE_CONTRAST, text + " on " + background + " in the " + themeName + " theme is " + found.toFixed(2));
}

test("every text colour can be read on every background in both themes", function readableColours() {
  for (const [themeName, media] of [["light", ""], ["dark", DARK_THEME]]) {
    const theme = themeColours(media);
    const textColours = Array.from(theme.keys()).filter(function isTextColour(name) { return TEXT_COLOURS.test(name); });
    assert.ok(textColours.length > 20);
    for (const text of textColours) {
      for (const background of BACKGROUNDS) {
        assertReadable(theme, text, background, themeName);
      }
    }
    assertReadable(theme, "--accent-fg", "--accent", themeName);
  }
});

test("the button that removes a pick you can't reach is red on a plain background, not on the pressed one", function offPathToggle() {
  assert.equal(declared(".is-off-path .pick-toggle", "color"), "var(--gain-negative)");
  assert.equal(declared(".is-off-path .pick-toggle", "background"), "var(--surface)");
});

test("the focus ring of a chosen option has another colour than the option, inside the box that cuts off what sticks out", function choiceFocusRing() {
  assert.equal(declared(".choice input:checked + span", "background"), "var(--accent)");
  assert.equal(declared(".choice input:checked:focus-visible + span", "outline-color"), "var(--accent-fg)");
  assert.equal(declared(".choices", "overflow"), "hidden");
  assert.equal(declared(".choice input:focus-visible + span", "outline-offset"), "-4px");
  assert.equal(declared(".mode-button:focus-visible", "outline-offset"), "-4px");
  assert.equal(declared(".mode-button[aria-pressed=\"true\"]:focus-visible", "outline-color"), "var(--accent-fg)");
});

test("the spec chooser puts a third spec on a second line where its box is too narrow for three", function specsWrap() {
  assert.equal(declared(".pane-box .choices", "flex-wrap"), "wrap");
});

test("a jump or keyboard focus stops below the top bar however tall it is, and at the window's edge where the bar doesn't stick", function jumpBelowTopBar() {
  assert.equal(declared("html", "scroll-padding-top"), "calc(var(--topbar-height, 100px) + 8px)");
  assert.equal(declared("html:has(.topbar :focus)", "scroll-padding-top"), "0", "a click or Tab in the bar itself never scrolls the page");
  assert.equal(declared(".topbar", "position"), "sticky");
  assert.equal(declared("html", "scroll-padding-top", "@media (max-width: 480px)"), "8px");
  assert.equal(declared(".topbar", "position", "@media (max-width: 480px)"), "static");
});

test("the tool pages' side list scrolls by itself while it sticks below the top bar, and is part of the page on narrow screens", function sideListScrolls() {
  assert.equal(declared(".crafting-summary", "position"), "sticky");
  assert.equal(declared(".crafting-summary", "top"), "calc(var(--topbar-height, 58px) + 14px)");
  assert.equal(declared(".crafting-summary", "max-height"), "calc(100vh - var(--topbar-height, 58px) - 30px)");
  assert.equal(declared(".crafting-summary", "overflow-y"), "auto");
  assert.equal(declared(".crafting-summary", "position", "@media (max-width: 860px)"), "static");
  assert.equal(declared(".crafting-summary", "max-height", "@media (max-width: 860px)"), "none");
});

test("the crafting search shows an item's tooltip inside its list, where the window never cuts it off and the rows below it still take the mouse", function searchTooltipInside() {
  assert.equal(declared(".item-search-tooltip", "right"), "8px");
  assert.equal(declared(".item-search-tooltip", "left"), undefined);
  assert.equal(declared(".item-search-tooltip", "pointer-events"), "none");
});

test("sources in the gear plan have an icon and no bullet, and a disabled button doesn't look busy", function plainSourcesAndButtons() {
  assert.equal(declared(".sources", "list-style"), "none");
  assert.equal(declared("button:disabled", "cursor"), "default");
});

test("no selector has two rules of its own in one place", function oneRulePerSelector() {
  const seen = new Set<string>();
  for (const rule of RULES) {
    const key = rule.media + " " + rule.selectors.join(", ");
    assert.equal(seen.has(key), false, key);
    seen.add(key);
  }
});

test("the crafting page's sharing tick box stays beside its long text", function sharingTickBox() {
  assert.equal(declared(".checkbox-line", "flex-wrap"), "wrap");
  assert.equal(declared(".checkbox-line.crafting-share", "flex-wrap"), "nowrap");
});

test("quality borders stand out on the character pane, which is dark in both themes", function qualityBordersOnDoll() {
  const scene = themeColours("").get("--scene-top") as string;
  for (const quality of ["poor", "common", "uncommon", "rare", "epic", "legendary"]) {
    const border = declared(".paperdoll .item-icon", "--quality-" + quality);
    assert.ok(border !== undefined && contrast(border, scene) >= READABLE_CONTRAST, quality);
  }
});
