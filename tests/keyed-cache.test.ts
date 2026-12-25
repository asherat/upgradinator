import test from "node:test";
import assert from "node:assert/strict";
import { entriesFor, forgetAllEntries, keyedCache } from "../web/src/keyed-cache.ts";

test("a keyed cache keeps its entries while its inputs stay the same", function keepsEntries() {
  const prices = {};
  const cache = keyedCache();
  entriesFor(cache, [prices, 2]).set(1, "kept");
  assert.equal(entriesFor(cache, [prices, 2]).get(1), "kept");
});

test("a keyed cache starts over when any of its inputs changes", function startsOver() {
  const prices = {};
  const cache = keyedCache();
  entriesFor(cache, [prices, 2]).set(1, "old");
  assert.equal(entriesFor(cache, [{}, 2]).get(1), undefined);
  entriesFor(cache, [prices, 2]).set(1, "old");
  assert.equal(entriesFor(cache, [prices, 1]).get(1), undefined);
});

test("a forgotten keyed cache is empty even for the same inputs", function forgetsEntries() {
  const prices = {};
  const cache = keyedCache();
  entriesFor(cache, [prices]).set(1, "old");
  forgetAllEntries();
  assert.equal(entriesFor(cache, [prices]).get(1), undefined);
});
