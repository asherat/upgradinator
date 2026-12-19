import test from "node:test";
import assert from "node:assert/strict";
import "./helpers/globals.ts";
import { raceBits } from "../tools/build-race-bits.ts";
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
