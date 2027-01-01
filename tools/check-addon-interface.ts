import fs from "node:fs";
import path from "node:path";
import { ROOT, latestBuild } from "./wago.ts";
import { reportOutput } from "./github-output.ts";

interface AddonTexts {
  toc: string;
  lua: string;
  site: string;
}

interface UpdatedAddon extends AddonTexts {
  version: string;
}

const ADDON_FILES: AddonTexts = {
  toc: path.join(ROOT, "addons", "Upgradinator", "Upgradinator.toc"),
  lua: path.join(ROOT, "addons", "Upgradinator", "Upgradinator.lua"),
  site: path.join(ROOT, "web", "src", "addon.ts")
};

export const DEV_ADDON_TOCS = [
  path.join(ROOT, "addons", "UpgradinatorAuction", "UpgradinatorAuction.toc"),
  path.join(ROOT, "addons", "UpgradinatorProbe", "UpgradinatorProbe.toc"),
  path.join(ROOT, "addons", "UpgradinatorScanner", "UpgradinatorScanner.toc")
];

export function interfaceOfVersion(version: string): number {
  const parts = version.split(".").map(Number);
  return parts[0] * 10000 + parts[1] * 100 + parts[2];
}

function tocField(text: string, field: string): string {
  const match = new RegExp("^## " + field + ":[ \\t]*([^\\r\\n]+)", "m").exec(text);
  if (match === null) {
    throw new Error("The addon's .toc has no ## " + field + " line.");
  }
  return match[1].trim();
}

export function tocInterface(text: string): number {
  return Number(tocField(text, "Interface"));
}

export function nextPatchVersion(version: string): string {
  const parts = version.split(".").map(Number);
  parts[2] += 1;
  return parts.join(".");
}

export function withInterface(toc: string, game: number): string {
  return toc.replace(/^## Interface:.*$/m, "## Interface: " + game);
}

export function updatedAddonFiles(texts: AddonTexts, game: number): UpdatedAddon {
  const version = nextPatchVersion(tocField(texts.toc, "Version"));
  return {
    version: version,
    toc: withInterface(texts.toc, game).replace(/^## Version:.*$/m, "## Version: " + version),
    lua: texts.lua.replace(/^local ADDON_VERSION = "[^"]*"/m, "local ADDON_VERSION = \"" + version + "\""),
    site: texts.site.replace(/^export const NEWEST_ADDON_VERSION = "[^"]*";/m, "export const NEWEST_ADDON_VERSION = \"" + version + "\";")
  };
}

function readAddonFiles(): AddonTexts {
  return {
    toc: fs.readFileSync(ADDON_FILES.toc, "utf8"),
    lua: fs.readFileSync(ADDON_FILES.lua, "utf8"),
    site: fs.readFileSync(ADDON_FILES.site, "utf8")
  };
}

function writeAddonFiles(updated: UpdatedAddon): void {
  fs.writeFileSync(ADDON_FILES.toc, updated.toc);
  fs.writeFileSync(ADDON_FILES.lua, updated.lua);
  fs.writeFileSync(ADDON_FILES.site, updated.site);
}

function updateDevAddonTocs(game: number): void {
  for (const tocPath of DEV_ADDON_TOCS) {
    fs.writeFileSync(tocPath, withInterface(fs.readFileSync(tocPath, "utf8"), game));
  }
}

export async function isAddonOutOfDate(): Promise<boolean> {
  return interfaceOfVersion(await latestBuild()) !== tocInterface(readAddonFiles().toc);
}

async function main(): Promise<void> {
  const shouldUpdate = process.argv.includes("--update");
  const build = await latestBuild();
  const game = interfaceOfVersion(build);
  const texts = readAddonFiles();
  const addon = tocInterface(texts.toc);
  if (game === addon) {
    console.log("The addon's interface " + addon + " matches Forever " + build + ".");
    reportOutput(["updated=false"]);
    return;
  }
  if (!shouldUpdate) {
    console.log("::error::Forever is now " + build + " (interface " + game + "), but the Upgradinator addon is built for " + addon + ". Run node tools/check-addon-interface.ts --update and publish the new addon version.");
    process.exitCode = 1;
    return;
  }
  const updated = updatedAddonFiles(texts, game);
  writeAddonFiles(updated);
  updateDevAddonTocs(game);
  console.log("::notice::Forever is now " + build + ": the addon is set to interface " + game + " as version " + updated.version + ". Check it once in game, and copy the scanner again.");
  reportOutput(["updated=true", "version=" + updated.version, "game=" + build]);
}

if (import.meta.main) {
  main().catch(function report(error) {
    console.log("::error::Couldn't check the addon's interface: " + error.message);
    process.exitCode = 1;
  });
}
