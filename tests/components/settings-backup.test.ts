import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { STORAGE_KEYS, defaultSettings, state } from "../../web/src/state.ts";
import { canUndoSettingsLoad, closeSettings, exportSettings, importSettings, undoSettingsLoad } from "../../web/src/ui/settings.ts";
import { usePageRedraw } from "../../web/src/ui/page-redraw.ts";
import type { Settings } from "../../web/src/types.ts";

interface Download {
  blob: Blob;
  fileName: string;
  objectUrl: string;
  revokedUrls: string[];
}

function statusLine(): HTMLElement {
  document.body.innerHTML = "<p id=\"status-line\"></p>";
  return document.getElementById("status-line") as HTMLElement;
}

function backedUpSettings(): Settings {
  return {
    characters: [
      {
        slug: "mira-stonebrook", displayName: "Mira Stonebrook", hiddenItemIds: [100, 101], skippedDungeons: ["Zul'Farrak"],
        playstyle: "dungeons", maxGoldPerUpgrade: 20, route: { startLevel: 43, legs: [{ zone: "Tanaris", toLevel: 47 }] }
      },
      { slug: "doran-kettleby", displayName: "Doran Kettleby", hiddenItemIds: [], skippedDungeons: [] }
    ],
    selectedCharacterSlug: "doran-kettleby",
    lookaheadLevels: 5,
    professionPlanPath: "profit",
    removedCharacters: { "nella-brightwater": 1795956253000 }
  };
}

function exportedDownload(): Download {
  const blobs: Blob[] = [];
  const links: HTMLAnchorElement[] = [];
  const revokedUrls: string[] = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation(function objectUrlOf(blob: Blob | MediaSource): string {
    blobs.push(blob as Blob);
    return "blob:upgradinator-settings";
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(function revoke(url: string): void {
    revokedUrls.push(url);
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function clicked(this: HTMLAnchorElement): void {
    links.push(this);
  });
  exportSettings();
  expect(blobs.length).toBe(1);
  expect(links.length).toBe(1);
  return { blob: blobs[0], fileName: links[0].download, objectUrl: links[0].href, revokedUrls: revokedUrls };
}

function savedSettings(): unknown {
  return JSON.parse(localStorage.getItem(STORAGE_KEYS.settings) || "null");
}

beforeEach(function startWithBackedUpSettings() {
  window.FOREVER_DUNGEONS = [{ name: "Zul'Farrak", minLevel: 44, areas: ["Zul'Farrak"], questIds: [] }];
  localStorage.clear();
  state.addonCharacters = null;
  state.snapshots = {};
  state.settings = backedUpSettings();
});

afterEach(function restoreSpies() {
  vi.restoreAllMocks();
});

test("saving a backup downloads the settings as a JSON file", async function exportsSettings() {
  const download = exportedDownload();
  expect(download.fileName).toBe("upgradinator-settings.json");
  expect(download.blob.type).toBe("application/json");
  expect(JSON.parse(await download.blob.text())).toEqual(backedUpSettings());
  expect(download.revokedUrls).toEqual([download.objectUrl]);
});

test("loading a backup file brings the saved settings back", async function importsBackup() {
  const line = statusLine();
  const text = await exportedDownload().blob.text();
  state.settings = defaultSettings();
  await importSettings(new File([text], "upgradinator-settings.json", { type: "application/json" }));
  expect(state.settings).toEqual(backedUpSettings());
  expect(savedSettings()).toEqual(backedUpSettings());
  expect(line.textContent).toBe("Settings loaded.");
  expect(line.dataset.kind).toBe("success");
});

test("a file that isn't JSON is refused and the settings stay as they were", async function refusesBrokenFile() {
  const line = statusLine();
  await importSettings(new File(["{ \"characters\": [ "], "upgradinator-settings.json"));
  expect(state.settings).toEqual(backedUpSettings());
  expect(savedSettings()).toBe(null);
  expect(line.textContent).toBe("That file is not a valid settings file. Nothing was changed.");
  expect(line.dataset.kind).toBe("error");
});

test("a JSON file that isn't a settings file is refused and nothing changes", async function refusesWrongFile() {
  const line = statusLine();
  await importSettings(new File([JSON.stringify({ realm: "Normal", items: [1, 2] })], "prices.json"));
  expect(state.settings).toEqual(backedUpSettings());
  expect(savedSettings()).toBe(null);
  expect(line.textContent).toBe("That file is not a valid settings file. Nothing was changed.");
  expect(line.dataset.kind).toBe("error");
});

test("a settings file with a character missing its name is refused whole", async function refusesBrokenCharacter() {
  const line = statusLine();
  const broken = { characters: [{ slug: "nella-brightwater", displayName: "Nella Brightwater" }, { slug: "nameless" }], selectedCharacterSlug: "nameless", lookaheadLevels: 2 };
  await importSettings(new File([JSON.stringify(broken)], "upgradinator-settings.json"));
  expect(state.settings).toEqual(backedUpSettings());
  expect(line.textContent).toBe("That file is not a valid settings file. Nothing was changed.");
  expect(line.dataset.kind).toBe("error");
});

test("a backup with an unknown plan tab or a bad removal time keeps only what is valid", async function keepsValidParts() {
  const line = statusLine();
  const odd = { characters: [{ slug: "nella-brightwater", displayName: "Nella Brightwater" }], selectedCharacterSlug: "nella-brightwater", lookaheadLevels: 3, professionPlanPath: "cheapest", removedCharacters: { "mira-stonebrook": 1795956253000, "doran-kettleby": "yesterday" } };
  await importSettings(new File([JSON.stringify(odd)], "upgradinator-settings.json"));
  expect(state.settings.professionPlanPath).toBe(undefined);
  expect(state.settings.removedCharacters).toEqual({ "mira-stonebrook": 1795956253000 });
  expect(line.dataset.kind).toBe("success");
});

test("loading a file can be undone until Settings closes, and the earlier settings come back", async function undoesLoad() {
  statusLine();
  const other = { characters: [{ slug: "mira-stonebrook", displayName: "Mira Stonebrook" }], selectedCharacterSlug: "mira-stonebrook", lookaheadLevels: 1 };
  await importSettings(new File([JSON.stringify(other)], "upgradinator-settings.json"));
  expect(state.settings.characters.map(function slugOf(character) { return character.slug; })).toEqual(["mira-stonebrook"]);
  expect(canUndoSettingsLoad()).toBe(true);
  undoSettingsLoad();
  expect(state.settings).toEqual(backedUpSettings());
  expect(savedSettings()).toEqual(backedUpSettings());
  expect(canUndoSettingsLoad()).toBe(false);
  await importSettings(new File([JSON.stringify(other)], "upgradinator-settings.json"));
  closeSettings();
  expect(canUndoSettingsLoad()).toBe(false);
});

test("a file whose path, plans or profession plans are broken loses only those parts, and a repeated character counts once", async function dropsBrokenParts() {
  const line = statusLine();
  const sound = { slug: "nella-brightwater", displayName: "Nella Brightwater", spec: "holy", route: { startLevel: 10, legs: [{ zone: "Westfall", toLevel: 15 }] }, plans: { holy: { head: [{ itemId: 5 }, { item: 6 }], neck: "ring", chest: { itemId: 7 }, feet: { item: 8 } }, shadow: 3 }, professionGuides: { Tailoring: { guide: {} }, Cooking: 4 } };
  const broken = { slug: "mira-stonebrook", displayName: "Mira Stonebrook", spec: 7, route: {}, plans: [], profitGuides: "none" };
  await importSettings(new File([JSON.stringify({ characters: [sound, broken, sound], selectedCharacterSlug: "mira-stonebrook", lookaheadLevels: 3 })], "upgradinator-settings.json"));
  expect(line.dataset.kind).toBe("success");
  expect(state.settings.characters.length).toBe(2);
  const [first, second] = state.settings.characters;
  expect(first.route).toEqual({ startLevel: 10, legs: [{ zone: "Westfall", toLevel: 15 }] });
  expect(first.plans).toEqual({ holy: { head: [{ itemId: 5 }], chest: [{ itemId: 7 }] } });
  expect(first.professionGuides).toEqual({});
  expect(second.spec).toBe(undefined);
  expect(second.route).toBe(undefined);
  expect(second.plans).toEqual({});
  expect(second.profitGuides).toEqual({});
});

test("a file the page can't draw is refused and the settings stay as they were", async function refusesUndrawableFile() {
  const line = statusLine();
  let draws = 0;
  usePageRedraw(function failsOnce() {
    draws += 1;
    if (draws === 1) {
      throw new Error("can't draw");
    }
  });
  await importSettings(new File([JSON.stringify({ characters: [{ slug: "mira-stonebrook", displayName: "Mira Stonebrook" }], selectedCharacterSlug: "mira-stonebrook", lookaheadLevels: 1 })], "upgradinator-settings.json"));
  usePageRedraw(function nothing() {
    return;
  });
  expect(state.settings).toEqual(backedUpSettings());
  expect(savedSettings()).toBe(null);
  expect(line.textContent).toBe("That file is not a valid settings file. Nothing was changed.");
});
