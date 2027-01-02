import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { DEV_ADDON_TOCS, interfaceOfVersion, tocInterface, nextPatchVersion, updatedAddonFiles, withInterface } from "../tools/check-addon-interface.ts";
import { ROOT } from "../tools/wago.ts";

function addonTexts() {
  return {
    toc: readFileSync("addons/Upgradinator/Upgradinator.toc", "utf8"),
    lua: readFileSync("addons/Upgradinator/Upgradinator.lua", "utf8"),
    site: readFileSync("web/src/addon.ts", "utf8")
  };
}

test("a Forever build version gives the interface number the addon's .toc must carry", function aForeverBuildVersionGives() {
  assert.equal(interfaceOfVersion("1.60.1.71139"), 16001);
  assert.equal(interfaceOfVersion("1.61.0.80000"), 16100);
  assert.equal(interfaceOfVersion("1.60.12.80000"), 16012);
});

test("reads the addon's interface number, also from a CRLF .toc", function readsTheAddonSInterface() {
  assert.equal(tocInterface("## Interface: 16001\r\n## Title: Upgradinator\r\n"), 16001);
  assert.match(String(tocInterface(addonTexts().toc)), /^\d{5}$/);
  assert.throws(function withoutInterface() { tocInterface("## Title: Upgradinator\n"); });
});

test("a new Forever version sets the interface and raises the addon's version in all three places", function aNewForeverVersionSets() {
  const texts = addonTexts();
  const current = /^## Version: ([^\r\n]+)/m.exec(texts.toc)?.[1];
  assert.ok(current);
  const updated = updatedAddonFiles(texts, 16100);
  assert.equal(updated.version, nextPatchVersion(current));
  assert.equal(tocInterface(updated.toc), 16100);
  assert.match(updated.toc, new RegExp("^## Version: " + updated.version.replace(/\./g, "\\.") + "\\r?$", "m"));
  assert.match(updated.lua, new RegExp("^local ADDON_VERSION = \"" + updated.version.replace(/\./g, "\\.") + "\"", "m"));
  assert.match(updated.site, new RegExp("^export const NEWEST_ADDON_VERSION = \"" + updated.version.replace(/\./g, "\\.") + "\";", "m"));
  assert.equal(updated.toc.split("\n").length, texts.toc.split("\n").length);
  assert.equal(nextPatchVersion("0.4.9"), "0.4.10");
});

test("a CRLF .toc keeps its line endings when updated", function aCrlfTocKeepsIts() {
  const updated = updatedAddonFiles({ toc: "## Interface: 16001\r\n## Version: 0.4.0\r\n## Title: Upgradinator\r\n", lua: "local ADDON_VERSION = \"0.4.0\"\r\n", site: "export const NEWEST_ADDON_VERSION = \"0.4.0\";\r\n" }, 16100);
  assert.equal(updated.toc, "## Interface: 16100\r\n## Version: 0.4.1\r\n## Title: Upgradinator\r\n");
  assert.equal(updated.lua, "local ADDON_VERSION = \"0.4.1\"\r\n");
  assert.equal(updated.site, "export const NEWEST_ADDON_VERSION = \"0.4.1\";\r\n");
});

test("a new Forever version also sets the interface of every developer addon, keeping its version", function devAddonsFollow() {
  const devAddons = readdirSync(path.join(ROOT, "addons")).filter(function isDevAddon(name) {
    return name !== "Upgradinator";
  });
  assert.deepEqual(DEV_ADDON_TOCS.map(function relativeOf(tocPath) { return path.relative(ROOT, tocPath); }).sort(), devAddons.map(function tocOf(name) { return path.join("addons", name, name + ".toc"); }).sort());
  const workflow = readFileSync(path.join(ROOT, ".github", "workflows", "data-refresh.yml"), "utf8");
  for (const tocPath of DEV_ADDON_TOCS) {
    assert.ok(workflow.includes(" " + path.relative(ROOT, tocPath).replaceAll("\\", "/") + " "), "the refresh doesn't commit " + path.basename(tocPath));
    const toc = readFileSync(tocPath, "utf8");
    const updated = withInterface(toc, 16100);
    assert.equal(tocInterface(updated), 16100);
    assert.equal(/^## Version: ([^\r\n]+)/m.exec(updated)?.[1], /^## Version: ([^\r\n]+)/m.exec(toc)?.[1]);
  }
  assert.equal(withInterface("## Interface: 16001\r\n## Version: 0.2.0\r\n", 16100), "## Interface: 16100\r\n## Version: 0.2.0\r\n");
});
