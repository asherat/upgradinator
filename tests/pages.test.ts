import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const WEB_DIRECTORY = new URL("../web/", import.meta.url);
const PUBLIC_DIRECTORY = new URL("../web/public/", import.meta.url);
const PAGES = ["index.html", "crafting.html", "professions.html"];
const BUILD_STAMP = "?build=__BUILD__";
const NEW_ISSUE_PAGE = "https://github.com/asherat/upgradinator/issues/new";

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

test("the footer credits Blizzard, wago.tools and Wowhead, names the trademarks and links Report a problem", function footerCredits() {
  const footer = footerOf("index.html");
  assert.match(footer, /Blizzard Entertainment's Battle\.net API/);
  assert.match(footer, /<a href="https:\/\/wago\.tools">wago\.tools<\/a>/);
  assert.match(footer, /<a href="https:\/\/www\.wowhead\.com\/forever">Wowhead<\/a>/);
  assert.match(footer, /World of Warcraft and Blizzard Entertainment are trademarks of Blizzard Entertainment, Inc\./);
  assert.match(footer, /not affiliated with or endorsed by Blizzard/);
  assert.ok(footer.includes("<a href=\"" + NEW_ISSUE_PAGE + "\">Report a problem</a>"));
});

test("the footer has a privacy policy and the wowsims MIT notice", function footerPrivacyAndLicences() {
  const footer = footerOf("index.html");
  const privacy = detailsTitled(footer, "Privacy");
  assert.match(privacy, /never uploaded/);
  assert.match(privacy, /collects nothing about you/);
  const licences = detailsTitled(footer, "Licences");
  assert.match(licences, /<a href="https:\/\/github\.com\/wowsims\/forever">wowsims\/forever<\/a>/);
  assert.match(licences, /MIT License/);
  assert.match(licences, /Copyright \(c\) 2022 wowsims team/);
  assert.match(licences, /The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software\./);
  assert.match(licences, /THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND/);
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

test("every page has the pin as its tab icon", function tabIcon() {
  for (const fileName of PAGES) {
    const icons = attributeValues(pageText(fileName), /<link rel="icon" type="image\/svg\+xml" href="([^"]+)">/g);
    assert.deepEqual(icons, ["icon.svg" + BUILD_STAMP], fileName);
  }
  assert.match(fs.readFileSync(new URL("icon.svg", PUBLIC_DIRECTORY), "utf8"), /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 64 64">/);
});
