import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseCsv, ROOT, wagoTable } from "../tools/wago.ts";

test("reads the rows of a game table, with quoted commas and line breaks", function readsRows() {
  const rows = parseCsv("ID,Display_lang\r\n25,\"Worn, but \"\"loved\"\"\nShortsword\"\r\n36,\r\n");
  assert.deepEqual(rows.map(function fieldsOf(row) { return [row.ID, row.Display_lang]; }), [["25", "Worn, but \"loved\"\nShortsword"], ["36", ""]]);
});

test("a column the game table doesn't have stops the build instead of reading as nothing", function refusesMissingColumns() {
  const [renamed] = parseCsv("ID,Field_1_60_2_72000_013\n25,7\n");
  assert.equal(renamed.ID, "25");
  assert.throws(function readSellPrice() { return renamed.SellPrice; }, /The game files have no column SellPrice/);
});

test("an answer without rows, such as a web page, stops the build instead of emptying a data file", function refusesEmptyTables() {
  for (const answer of ["<!doctype html>\n<title>Just a moment</title>\n", "<!doctype html><title>Just a moment</title>", "ID,SellPrice\n", ""]) {
    assert.throws(function readAnswer() { parseCsv(answer); }, /without rows/);
  }
});

test("a web page answered instead of a table isn't kept, so the next try downloads the table", async function keepsOnlyTables() {
  const build = "test-" + process.pid;
  const answers = ["<!doctype html>\n<title>Just a moment</title>\n", "ID,SellPrice\n25,7\n"];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async function answerNext() { return new Response(answers.shift()); };
  try {
    await assert.rejects(wagoTable("ItemSparse", build), /without rows/);
    assert.equal((await wagoTable("ItemSparse", build))[0].SellPrice, "7");
    assert.equal((await wagoTable("ItemSparse", build))[0].SellPrice, "7", "the third read comes from the kept file");
  } finally {
    globalThis.fetch = realFetch;
    fs.rmSync(path.join(ROOT, "data", "cache", "wago", build), { recursive: true, force: true });
  }
});
