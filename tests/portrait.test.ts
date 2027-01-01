import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { addonSnapshot } from "../web/src/addon-save.ts";
import type { AddonCharacter } from "../web/src/addon-save.ts";
import { classIconUrl } from "../web/src/prices.ts";
import { portraitFailed, portraitView } from "../web/src/ui/portrait.ts";

function savedCharacter(guid: string): AddonCharacter {
  return {
    slug: "nella-brightwater",
    displayName: "Nella Brightwater",
    savedAt: 1795956253000,
    record: { level: 30, character: { guid: guid, className: "Warrior", classFile: "WARRIOR", raceName: "Human", factionGroup: "Alliance" }, gameRules: { pvp: false } },
    perks: null,
    addonVersion: "0.4.1"
  };
}

test("the portrait is the armory's render, found from the realm and the hex character id in the addon's GUID", function portraitFromGuid() {
  resetPlanner();
  const snapshot = addonSnapshot(savedCharacter("Player-1234-0000ABCD"));
  const url = "https://render.worldofwarcraft.com/forever-eu/character/1234/205/43981-main-raw.png";
  assert.equal(snapshot.render, url);
  assert.deepEqual(portraitView(snapshot), {
    renderClass: "character-render",
    renderStyle: { "--render-image": "url(\"" + url + "\")" },
    checkUrl: url,
    classIcon: "",
    ringStyle: {}
  });
});

test("a character id that is a multiple of 256 goes in the armory's first folder", function firstFolder() {
  resetPlanner();
  assert.equal(addonSnapshot(savedCharacter("Player-1234-00000200")).render, "https://render.worldofwarcraft.com/forever-eu/character/1234/0/512-main-raw.png");
});

test("a GUID that isn't a player's gives no portrait", function noPortraitWithoutPlayerGuid() {
  resetPlanner();
  assert.equal(addonSnapshot(savedCharacter("")).render, null);
  assert.equal(addonSnapshot(savedCharacter("Creature-0-1234-0-12-299-0000ABCD")).render, null);
  assert.equal(addonSnapshot(savedCharacter("Player-1234-00000000")).render, null);
  assert.equal(addonSnapshot(savedCharacter("Player-0000ABCD")).render, null);
  assert.equal(addonSnapshot(savedCharacter("Player-0-0000ABCD")).render, null);
});

test("a character the armory hasn't drawn gets its class icon in a ring of its class colour", function classIconWhenNotDrawn() {
  resetPlanner();
  const snapshot = addonSnapshot(savedCharacter("Player-1234-0000BEEF"));
  const otherSnapshot = addonSnapshot(savedCharacter("Player-1234-0000CAFE"));
  const url = "https://render.worldofwarcraft.com/forever-eu/character/1234/239/48879-main-raw.png";
  assert.equal(snapshot.render, url);
  assert.equal(portraitView(snapshot).checkUrl, url);
  portraitFailed(url);
  assert.deepEqual(portraitView(snapshot), {
    renderClass: "character-render render-missing",
    renderStyle: {},
    checkUrl: null,
    classIcon: classIconUrl("warrior"),
    ringStyle: { borderColor: "var(--class-warrior)" }
  });
  assert.equal(portraitView(otherSnapshot).checkUrl, otherSnapshot.render);
});

test("a character without a portrait gets its class icon at once", function classIconWithoutPortrait() {
  resetPlanner();
  const view = portraitView(addonSnapshot(savedCharacter("")));
  assert.equal(view.renderClass, "character-render render-missing");
  assert.equal(view.classIcon, classIconUrl("warrior"));
  assert.notEqual(view.classIcon, "");
  assert.deepEqual(view.ringStyle, { borderColor: "var(--class-warrior)" });
});
