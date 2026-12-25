import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { PendingGap } from "../../web/src/route.ts";
import type { GuideZone, RouteLeg, Snapshot } from "../../web/src/types.ts";

interface Filler {
  zone: GuideZone;
  classes: string;
  text: string;
}

interface GapView {
  question: string;
  stayText: string;
  fillers: Filler[];
  earlyText: string;
}

const calls = vi.hoisted(function sharedCalls() {
  const closed: unknown[][] = [];
  const viewArguments: unknown[][] = [];
  const view: GapView = { question: "", stayText: "", fillers: [], earlyText: "" };
  return { closed: closed, cancelled: 0, viewArguments: viewArguments, view: view };
});

vi.mock("../../web/src/ui/route-views.ts", function routeViewsMock() {
  return {
    gapResolverView: function gapView(gap: PendingGap, legs: RouteLeg[], factionType: string, dungeons: boolean, raceId?: number) {
      calls.viewArguments.push([gap, legs, factionType, dungeons, raceId]);
      return calls.view;
    }
  };
});
vi.mock("../../web/src/ui/route-actions.ts", function routeActionsMock() {
  return {
    closeGap: function close(resolution: string, fillerZone: string | undefined) { calls.closed.push([resolution, fillerZone]); },
    cancelGap: function cancel() { calls.cancelled += 1; }
  };
});

const GapResolver = (await import("../../web/src/components/GapResolver.vue")).default;

const SNAPSHOT: Snapshot = { level: 36, className: "Shaman", factionType: "HORDE", raceId: 96, ruleset: "Normal", equipment: {}, professions: [], reputations: {} };
const GAP: PendingGap = { zone: "Tanaris", fromLevel: 38, startLevel: 40 };
const LEGS: RouteLeg[] = [{ zone: "Stranglethorn Vale", fromLevel: 30, toLevel: 38 }];
const DESOLACE: GuideZone = { name: "Desolace", tier: "B", minLevel: 33, maxLevel: 40, faction: "", note: "" };
const DUSTWALLOW: GuideZone = { name: "Dustwallow Marsh", tier: "A", minLevel: 35, maxLevel: 45, faction: "", note: "" };

beforeEach(function resetCalls() {
  calls.closed.length = 0;
  calls.cancelled = 0;
  calls.viewArguments.length = 0;
  calls.view = {
    question: "Tanaris starts at level 40, but your path reaches 38. How do you want to close the gap?",
    stayText: "Stay in Stranglethorn Vale until 40",
    fillers: [
      { zone: DUSTWALLOW, classes: "route-gap-option tier-a", text: " Fill 38–40 in Dustwallow Marsh" },
      { zone: DESOLACE, classes: "route-gap-option tier-b", text: " Fill 38–40 in Desolace" }
    ],
    earlyText: "Start Tanaris early at 38 (quests will be harder)"
  };
});

function resolver(dungeons: boolean) {
  return mount(GapResolver, { props: { gap: GAP, legs: LEGS, snapshot: SNAPSHOT, dungeons: dungeons }, global: { stubs: { TierBadge: true } } });
}

function textOf(button: { text: () => string }): string {
  return button.text();
}

test("a gap asks how to close it and offers staying, filler zones, starting early and Cancel, in that order", function gapOptions() {
  const view = resolver(false);
  expect(view.find(".route-gap p").text()).toBe("Tanaris starts at level 40, but your path reaches 38. How do you want to close the gap?");
  expect(view.findAll("button").map(textOf)).toEqual([
    "Stay in Stranglethorn Vale until 40",
    "Fill 38–40 in Dustwallow Marsh",
    "Fill 38–40 in Desolace",
    "Start Tanaris early at 38 (quests will be harder)",
    "Cancel"
  ]);
  expect(calls.viewArguments[0]).toEqual([GAP, LEGS, "HORDE", false, 96]);
});

test("the options are worked out for dungeons when you level in dungeons", function dungeonGap() {
  resolver(true);
  expect(calls.viewArguments[0]).toEqual([GAP, LEGS, "HORDE", true, 96]);
});

test("staying in the last zone closes the gap without a filler zone", async function stays() {
  const view = resolver(false);
  const stay = view.findAll("button")[0];
  expect(stay.classes()).toEqual(["route-gap-option"]);
  await stay.trigger("click");
  expect(calls.closed).toEqual([["stay", undefined]]);
  expect(calls.cancelled).toBe(0);
});

test("with no leg to stay in there is no Stay option", function noStay() {
  calls.view.stayText = "";
  const view = resolver(false);
  expect(view.findAll("button").map(textOf)).toEqual([
    "Fill 38–40 in Dustwallow Marsh",
    "Fill 38–40 in Desolace",
    "Start Tanaris early at 38 (quests will be harder)",
    "Cancel"
  ]);
});

test("each filler zone shows its tier and colour, and choosing one fills the gap with that zone", async function fills() {
  const view = resolver(false);
  const fillers = view.findAll("button.route-gap-option").slice(1, 3);
  expect(fillers[0].classes()).toEqual(["route-gap-option", "tier-a"]);
  expect(fillers[0].find("tier-badge-stub").attributes("tier")).toBe("A");
  expect(fillers[1].classes()).toEqual(["route-gap-option", "tier-b"]);
  expect(fillers[1].find("tier-badge-stub").attributes("tier")).toBe("B");
  await fillers[1].trigger("click");
  await fillers[0].trigger("click");
  expect(calls.closed).toEqual([["fill", "Desolace"], ["fill", "Dustwallow Marsh"]]);
});

test("without filler zones only staying, starting early and Cancel are left", function noFillers() {
  calls.view.fillers = [];
  const view = resolver(false);
  expect(view.find("tier-badge-stub").exists()).toBe(false);
  expect(view.findAll("button").map(textOf)).toEqual(["Stay in Stranglethorn Vale until 40", "Start Tanaris early at 38 (quests will be harder)", "Cancel"]);
});

test("starting the zone early closes the gap without a filler zone", async function startsEarly() {
  const view = resolver(false);
  const early = view.findAll("button.route-gap-option")[3];
  expect(early.text()).toBe("Start Tanaris early at 38 (quests will be harder)");
  await early.trigger("click");
  expect(calls.closed).toEqual([["early", undefined]]);
});

test("Cancel drops the question and changes nothing on the path", async function cancels() {
  const view = resolver(false);
  const cancel = view.find("button.link");
  expect(cancel.text()).toBe("Cancel");
  await cancel.trigger("click");
  expect(calls.cancelled).toBe(1);
  expect(calls.closed).toEqual([]);
});

test("every option is a plain button, so none submits a form", function buttonTypes() {
  const types = resolver(false).findAll("button").map(function typeOf(button) { return button.attributes("type"); });
  expect(types).toEqual(["button", "button", "button", "button", "button"]);
});
