import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { validatedSettings } from "../web/src/settings.ts";

const CAT = "druid-feral-cat";

test("a plan's pick keeps that it's one to buy, loses a bad value for it, and is never dropped for one", function dropsBadToBuy() {
  resetPlanner();
  const picks = [{ itemId: 1, toBuy: true }, { itemId: 2, toBuy: false }, { itemId: 3, toBuy: "true" }, { itemId: 4, toBuy: null, enchantId: 66 }, { itemId: 5, toBuy: true, enchantId: "66" }, { itemId: 6 }];
  const settings = validatedSettings({ characters: [{ slug: "a", displayName: "A", plans: { [CAT]: { FEET: picks, HEAD: { itemId: 7, toBuy: 1 } } } }] });
  assert.ok(settings);
  assert.deepEqual(settings.characters[0].plans, {
    [CAT]: {
      FEET: [{ itemId: 1, toBuy: true }, { itemId: 2 }, { itemId: 3 }, { itemId: 4, enchantId: 66 }, { itemId: 5, toBuy: true }, { itemId: 6 }],
      HEAD: [{ itemId: 7 }]
    }
  });
});
