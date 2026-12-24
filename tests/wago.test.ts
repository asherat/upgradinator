import test from "node:test";
import assert from "node:assert/strict";
import { parseCsv } from "../tools/wago.ts";

test("reads the rows of a game table, with quoted commas and line breaks", function readsRows() {
  const rows = parseCsv("ID,Display_lang\r\n25,\"Worn, but \"\"loved\"\"\nShortsword\"\r\n36,\r\n");
  assert.deepEqual(rows.map(function fieldsOf(row) { return [row.ID, row.Display_lang]; }), [["25", "Worn, but \"loved\"\nShortsword"], ["36", ""]]);
});

test("a column the game table doesn't have stops the build instead of reading as nothing", function refusesMissingColumns() {
  const [renamed] = parseCsv("ID,Field_1_60_2_72000_013\n25,7\n");
  assert.equal(renamed.ID, "25");
  assert.throws(function readSellPrice() { return renamed.SellPrice; }, /The game files have no column SellPrice/);
  const [page] = parseCsv("<!doctype html>\n<title>Just a moment</title>\n");
  assert.throws(function readId() { return page.ID; }, /The game files have no column ID/);
});
