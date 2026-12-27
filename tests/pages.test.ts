import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const WEB_DIRECTORY = new URL("../web/", import.meta.url);
const PUBLIC_DIRECTORY = new URL("../web/public/", import.meta.url);
const PAGES = ["index.html", "crafting.html", "professions.html"];
const BUILD_STAMP = "?build=__BUILD__";
const NEW_ISSUE_PAGE = "https://github.com/asherat/upgradinator/issues/new?body=";
const NEW_ISSUE_TEXT = "Version: __VERSION__\nPage:\nClass and level:\nWhat's wrong:";

function pageText(fileName: string): string {
  return fs.readFileSync(new URL(fileName, WEB_DIRECTORY), "utf8").replace(/\r\n/g, "\n");
}

function footerOf(fileName: string): string {
  const match = /<footer class="site-footer">[\s\S]*?<\/footer>/.exec(pageText(fileName));
  assert.ok(match !== null, fileName + " has no site footer");
  return match[0];
}

function detailsTitled(footer: string, summary: string): string {
  const pattern = new RegExp("<details>\\s*<summary>" + summary + "</summary>[\\s\\S]*?</details>");
  const match = pattern.exec(footer);
  assert.ok(match !== null, "no " + summary + " details");
  return match[0];
}

function attributeValues(text: string, pattern: RegExp): string[] {
  const values: string[] = [];
  for (const match of text.matchAll(pattern)) {
    values.push(match[1]);
  }
  return values;
}

function plainScriptSources(text: string): string[] {
  return attributeValues(text, /<script src="([^"]+)"><\/script>/g);
}

function withoutBuildStamp(url: string): string {
  return url.slice(0, url.length - BUILD_STAMP.length);
}

test("every page ends with the same footer", function sameFooter() {
  const footer = footerOf("index.html");
  for (const fileName of PAGES) {
    assert.equal(footerOf(fileName), footer, fileName);
    const text = pageText(fileName);
    const afterFooter = text.slice(text.indexOf("</footer>") + "</footer>".length, text.indexOf("</body>"));
    const notShown = /<script\b[^>]*><\/script>|<div id="[^"]+"><\/div>/g;
    assert.equal(afterFooter.replace(notShown, "").trim(), "", fileName + " shows something after its footer");
    assert.ok(text.indexOf("</main>") < text.indexOf("<footer"), fileName + " has its footer inside the page content");
  }
});

test("the footer credits Blizzard, wago.tools and Wowhead and names the trademarks", function footerCredits() {
  const footer = footerOf("index.html");
  assert.match(footer, /Blizzard Entertainment's Battle\.net API/);
  assert.match(footer, /<a href="https:\/\/wago\.tools">wago\.tools<\/a>/);
  assert.match(footer, /<a href="https:\/\/www\.wowhead\.com\/forever">Wowhead<\/a>/);
  assert.match(footer, /World of Warcraft and Blizzard Entertainment are trademarks of Blizzard Entertainment, Inc\./);
  assert.match(footer, /not affiliated with or endorsed by Blizzard/);
});

test("Report a problem opens an issue that asks for the version, page, class and level", function reportAProblem() {
  const [link] = attributeValues(footerOf("index.html"), /<a href="([^"]+)">Report a problem<\/a>/g);
  assert.ok(link.startsWith(NEW_ISSUE_PAGE), link);
  assert.equal(decodeURIComponent(link.slice(NEW_ISSUE_PAGE.length)), NEW_ISSUE_TEXT);
});

test("the footer has a privacy policy and the wowsims MIT notice", function footerPrivacyAndLicences() {
  const footer = footerOf("index.html");
  const privacy = detailsTitled(footer, "Privacy");
  assert.match(privacy, /never uploaded/);
  assert.match(privacy, /a portrait by your character's ID/);
  assert.match(privacy, /GitHub Pages, which logs IP addresses/);
  assert.match(privacy, /collects nothing about you/);
  const licences = detailsTitled(footer, "Licences");
  assert.match(licences, /<a href="https:\/\/github\.com\/wowsims\/forever">wowsims\/forever<\/a>/);
  assert.match(licences, /MIT License/);
  assert.match(licences, /Copyright \(c\) 2022 wowsims team/);
  assert.match(licences, /The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software\./);
  assert.match(licences, /THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND/);
});

test("the footer links the licences of the packages the build bundles, which the build writes", function bundledLicences() {
  assert.match(detailsTitled(footerOf("index.html"), "Licences"), /<a href="licences\.txt">Vue<\/a>/);
  assert.match(fs.readFileSync(new URL("../vite.config.mts", import.meta.url), "utf8"), /license: \{ fileName: "licences\.txt" \}/);
});

test("plain data scripts and stylesheets carry the build stamp, and only the page entry is bundled", function buildStamps() {
  for (const fileName of PAGES) {
    const text = pageText(fileName);
    const scripts = plainScriptSources(text);
    assert.ok(scripts.length > 0, fileName);
    for (const source of scripts) {
      assert.ok(source.endsWith(BUILD_STAMP), fileName + ": " + source);
      assert.ok(fs.existsSync(new URL(withoutBuildStamp(source), PUBLIC_DIRECTORY)), fileName + ": " + source + " is not a public file");
    }
    const stylesheets = attributeValues(text, /<link rel="stylesheet" href="([^"]+)">/g);
    assert.ok(stylesheets.length > 0, fileName);
    assert.equal(attributeValues(text, /(<link\b[^>]*\bstylesheet\b[^>]*>)/g).length, stylesheets.length, fileName + " has a stylesheet link of another form");
    for (const href of stylesheets) {
      assert.ok(href.endsWith(BUILD_STAMP), fileName + ": " + href);
      assert.ok(fs.existsSync(new URL(withoutBuildStamp(href), PUBLIC_DIRECTORY)), fileName + ": " + href + " is not a public file");
    }
    const bundled = attributeValues(text, /<script type="module" src="([^"]+)"><\/script>/g);
    assert.equal(bundled.length, 1, fileName);
    assert.equal(attributeValues(text, /<script\b[^>]*\bsrc="([^"]+)"/g).length, scripts.length + bundled.length, fileName + " has a script tag neither plain nor the page entry");
  }
});

test("every page tells search engines what Upgradinator is", function pageDescriptions() {
  for (const fileName of PAGES) {
    const descriptions = attributeValues(pageText(fileName), /<meta name="description" content="([^"]+)">/g);
    assert.deepEqual(descriptions, ["Gear, leveling and crafting planner for World of Warcraft: Forever characters."], fileName);
  }
});

test("every page has the pin as its tab icon", function tabIcon() {
  for (const fileName of PAGES) {
    const icons = attributeValues(pageText(fileName), /<link rel="icon" type="image\/svg\+xml" href="([^"]+)">/g);
    assert.deepEqual(icons, ["icon.svg" + BUILD_STAMP], fileName);
  }
  assert.match(fs.readFileSync(new URL("icon.svg", PUBLIC_DIRECTORY), "utf8"), /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 64 64">/);
});

const SOURCE_DIRECTORY = new URL("../web/src/", import.meta.url);
const PAGE_ENTRIES: Record<string, string> = { "index.html": "main.ts", "crafting.html": "crafting.ts", "professions.html": "professions.ts" };
const GEAR_ONLY_DATA: Record<string, string> = {
  FOREVER_BOSS_DROPS: "it names the bosses of gear drops",
  FOREVER_ELITE_QUEST_IDS: "only gear quests check it",
  FOREVER_ENCHANTS: "only gear scores count enchants",
  FOREVER_FAVOR_ITEMS: "only gear crafts check whether their pattern costs Merchant's Favor",
  FOREVER_ITEM_EFFECTS: "only gear scores count effects"
};
const STANDINGS_DATA: Record<string, string> = {
  FOREVER_REPUTATIONS: "only gear rows and a plan's patterns name factions",
  FOREVER_VENDOR_REPUTATIONS: "only vendor gear and a plan's patterns need it"
};
const UNREAD_DATA: Record<string, Record<string, string>> = {
  "index.html": { FOREVER_STACK_SIZES: "only profession plans pay postage" },
  "crafting.html": Object.assign({ FOREVER_STACK_SIZES: "only profession plans pay postage" }, STANDINGS_DATA, GEAR_ONLY_DATA),
  "professions.html": Object.assign({ FOREVER_ITEMS: "worn gear details matter only on the gear page" }, GEAR_ONLY_DATA)
};

function codeImportsOf(text: string): string[] {
  const imports: string[] = [];
  for (const match of text.matchAll(/(?:import|export)\s+(type\s+)?(?:[^;"]*?\sfrom\s+)?"(\.[^"]+)"/g)) {
    if (match[1] === undefined) {
      imports.push(match[2]);
    }
  }
  return imports;
}

function pageModules(entry: string): Map<string, string> {
  const modules = new Map<string, string>();
  const waiting = [new URL(entry, SOURCE_DIRECTORY)];
  while (waiting.length > 0) {
    const url = waiting.pop() as URL;
    if (modules.has(url.href)) {
      continue;
    }
    const text = fs.readFileSync(url, "utf8");
    modules.set(url.href, text);
    for (const path of codeImportsOf(text)) {
      waiting.push(new URL(path, url));
    }
  }
  return modules;
}

function globalsDefinedBy(scripts: string[]): Set<string> {
  const defined = new Set<string>();
  for (const script of scripts) {
    for (const name of attributeValues(fs.readFileSync(new URL(script, PUBLIC_DIRECTORY), "utf8"), /window\.([A-Z_]+)\s*=/g)) {
      defined.add(name);
    }
  }
  return defined;
}

function loadedScripts(fileName: string, modules: Map<string, string>): string[] {
  const scripts = plainScriptSources(pageText(fileName)).map(withoutBuildStamp);
  for (const text of modules.values()) {
    scripts.push(...attributeValues(text, /"(data\/[a-z-]+\.js)"/g));
  }
  return scripts;
}

function globalsRead(modules: Map<string, string>): Set<string> {
  const read = new Set<string>();
  for (const text of modules.values()) {
    for (const name of attributeValues(text, /window\.(FOREVER_[A-Z_]+|GAME_RULES|ZONE_GUIDE)\b/g)) {
      read.add(name);
    }
  }
  return read;
}

test("each page loads every data script its code reads, apart from data only another page's code uses", function pagesLoadTheirData() {
  for (const fileName of PAGES) {
    const modules = pageModules(PAGE_ENTRIES[fileName]);
    const defined = globalsDefinedBy(loadedScripts(fileName, modules));
    const read = globalsRead(modules);
    const unread = UNREAD_DATA[fileName];
    for (const name of read) {
      assert.ok(defined.has(name) || unread[name] !== undefined, fileName + " reads window." + name + " but loads no script that sets it");
    }
    for (const name of Object.keys(unread)) {
      assert.ok(read.has(name) && !defined.has(name), fileName + " lists window." + name + " as unread (" + unread[name] + "), but its code no longer reads it or the page loads it");
    }
  }
});

test("every page has a top bar and keeps its height for the styles that need it", function pagesFollowTopBar() {
  for (const fileName of PAGES) {
    assert.match(pageText(fileName), /<header class="topbar">/, fileName);
    const code = Array.from(pageModules(PAGE_ENTRIES[fileName]).values()).join("\n");
    assert.match(code, /^ *followTopBarHeight\(\);/m, fileName);
  }
});

test("the tool pages bundle none of the gear page's ranking and card modules", function toolPagesLeaveGearModulesOut() {
  const gearModules = [new URL("upgrades.ts", SOURCE_DIRECTORY).href, new URL("ui/upgrade-card.ts", SOURCE_DIRECTORY).href];
  for (const fileName of ["crafting.html", "professions.html"]) {
    const modules = pageModules(PAGE_ENTRIES[fileName]);
    for (const href of gearModules) {
      assert.equal(modules.has(href), false, fileName + " bundles " + href);
    }
  }
});
