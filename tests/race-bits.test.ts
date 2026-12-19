import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/globals.ts";
import { missingRaces, raceBits } from "../tools/build-race-bits.ts";
import { QUESTIE } from "../web/src/questie.ts";

test("each playable race gets its game-file bit as a mask value, and races without one are left out", function racesGetTheirBits() {
  const bits = raceBits([
    { ID: "1", PlayableRaceBit: "0" },
    { ID: "5", PlayableRaceBit: "4" },
    { ID: "12", PlayableRaceBit: "-1" },
    { ID: "96", PlayableRaceBit: "33" }
  ]);
  assert.deepEqual(bits, { 1: 1, 5: 16, 96: 8589934592 });
});

test("a quest's race mask is read with the race bits from the game files", function readsRaceBitsGlobal() {
  const saved = window.FOREVER_RACE_BITS;
  window.FOREVER_RACE_BITS = { 5: 64, 96: 17179869184 };
  try {
    assert.equal(QUESTIE.allowsRace(64, 5), true);
    assert.equal(QUESTIE.allowsRace(16, 5), false);
    assert.equal(QUESTIE.allowsRace(17179869184 + 16, 96), true);
    assert.equal(QUESTIE.allowsRace(1, 42), true, "a race the game files don't list isn't filtered");
    assert.equal(QUESTIE.allowsRace(1, undefined), true, "a save without a race isn't filtered");
  } finally {
    window.FOREVER_RACE_BITS = saved;
  }
});

test("the builder names the core races a game-file table lacks, so a renamed column never ships without race filtering", function namesMissingRaces() {
  const all = { 1: 1, 2: 2, 3: 4, 4: 8, 5: 16, 6: 32, 7: 64, 8: 128, 95: 4294967296, 96: 8589934592 };
  assert.deepEqual(missingRaces(all), []);
  assert.deepEqual(missingRaces({}), ["1", "2", "3", "4", "5", "6", "7", "8", "95", "96"]);
  assert.deepEqual(missingRaces({ 1: 1, 2: 2, 3: 4, 4: 8, 5: 16, 6: 32, 7: 64, 8: 128, 95: 4294967296 }), ["96"]);
});
