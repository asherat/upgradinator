import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { Place } from "../../web/src/questie.ts";

interface PlaceView {
  description: string;
  mapAttributes: Record<string, string>;
  classes: string;
  waypoint: string;
  coordinates: string;
  waypointTitle: string;
}

const calls = vi.hoisted(function sharedCalls() {
  const copied: string[] = [];
  const places: unknown[] = [];
  const unknown: PlaceView = { description: "Quest giver unknown", mapAttributes: {}, classes: "muted", waypoint: "", coordinates: "", waypointTitle: "Copy  for Questie or TomTom" };
  const known: PlaceView = { description: "", mapAttributes: {}, classes: "", waypoint: "", coordinates: "", waypointTitle: "" };
  return { copied: copied, places: places, unknown: unknown, known: known };
});

vi.mock("../../web/src/ui/quest-steps.ts", function questStepsMock() {
  return {
    questPlaceView: function placeView(place: unknown) {
      calls.places.push(place);
      if (place === null) {
        return calls.unknown;
      }
      return calls.known;
    },
    copyWaypoint: function copy(text: string) { calls.copied.push(text); }
  };
});

const QuestPlace = (await import("../../web/src/components/QuestPlace.vue")).default;

const TRENTON: Place = { kind: "npc", name: "Trenton Lighthammer", title: "", zone: "Tanaris", x: 51.4, y: 28.7 };

beforeEach(function resetCalls() {
  calls.copied.length = 0;
  calls.places.length = 0;
  calls.known = {
    description: "From Trenton Lighthammer in Tanaris",
    mapAttributes: { "data-map-zone": "Tanaris", "data-map-x": "51.4", "data-map-y": "28.7" },
    classes: "muted has-map",
    waypoint: "/way Tanaris 51.4 28.7",
    coordinates: "(51.4, 28.7)",
    waypointTitle: "Copy /way Tanaris 51.4 28.7 for Questie or TomTom"
  };
});

function questPlace(place: Place | null) {
  return mount(QuestPlace, { props: { place: place } });
}

test("a quest with a known giver says who and where, opens the zone's map there and shows the coordinates", function knownPlace() {
  const view = questPlace(TRENTON);
  expect(calls.places).toEqual([TRENTON]);
  expect(view.text()).toBe("From Trenton Lighthammer in Tanaris (51.4, 28.7)");
  expect(view.classes()).toEqual(["muted", "has-map"]);
  expect(view.attributes("data-map-zone")).toBe("Tanaris");
  expect(view.attributes("data-map-x")).toBe("51.4");
  expect(view.attributes("data-map-y")).toBe("28.7");
  const waypoint = view.find("button.waypoint");
  expect(waypoint.text()).toBe("(51.4, 28.7)");
  expect(waypoint.attributes("type")).toBe("button");
  expect(waypoint.attributes("title")).toBe("Copy /way Tanaris 51.4 28.7 for Questie or TomTom");
});

test("clicking the coordinates copies the waypoint command", async function copiesWaypoint() {
  const view = questPlace(TRENTON);
  expect(calls.copied).toEqual([]);
  await view.find("button.waypoint").trigger("click");
  expect(calls.copied).toEqual(["/way Tanaris 51.4 28.7"]);
});

test("a quest without a known giver says so, with no map and nothing to copy", function unknownPlace() {
  const view = questPlace(null);
  expect(calls.places).toEqual([null]);
  expect(view.text()).toBe("Quest giver unknown");
  expect(view.classes()).toEqual(["muted"]);
  expect(view.attributes("data-map-zone")).toBeUndefined();
  expect(view.find("button").exists()).toBe(false);
});

test("a giver whose spot isn't known is named without coordinates", function placeWithoutCoordinates() {
  calls.known = { description: "From Trenton Lighthammer in Tanaris", mapAttributes: { "data-map-zone": "Tanaris" }, classes: "muted has-map", waypoint: "", coordinates: "", waypointTitle: "Copy  for Questie or TomTom" };
  const view = questPlace(Object.assign({}, TRENTON, { x: null, y: null }));
  expect(view.text()).toBe("From Trenton Lighthammer in Tanaris");
  expect(view.attributes("data-map-zone")).toBe("Tanaris");
  expect(view.find("button.waypoint").exists()).toBe(false);
});

test("the line follows the quest's place when it changes", async function placeChanges() {
  const view = questPlace(null);
  expect(view.find("button.waypoint").exists()).toBe(false);
  await view.setProps({ place: TRENTON });
  expect(view.text()).toBe("From Trenton Lighthammer in Tanaris (51.4, 28.7)");
  expect(view.find("button.waypoint").exists()).toBe(true);
});
