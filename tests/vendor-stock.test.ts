import test from "node:test";
import assert from "node:assert/strict";

import { stockLimits, vendorStockProblem } from "../tools/build-vendor-stock.ts";

test("an item is limited for a side only when every vendor there sells it in limited stock", function limitsPerSide() {
  assert.deepEqual(stockLimits([{ id: 1, stock: 3, react: [1, 1] }]), { A: 3, H: 3 });
  assert.deepEqual(stockLimits([{ id: 1, stock: 2, react: [1, -1] }, { id: 2, stock: -1, react: [-1, 1] }]), { A: 2 });
  assert.deepEqual(stockLimits([{ id: 1, stock: 2, react: [1, 1] }, { id: 2, react: [1, -1] }]), { H: 2 });
  assert.deepEqual(stockLimits([{ id: 1, stock: 2, react: [1, 1] }, { id: 2, stock: 5, react: [1, 1] }]), { A: 5, H: 5 });
  assert.deepEqual(stockLimits([{ id: 1, stock: 2 }]), {});
});

test("a much shorter list is refused, so a changed Wowhead page never drops the stock limits", function refusesDrops() {
  assert.match(vendorStockProblem(0, 152) || "", /Only 0 items .* down from 152/);
  assert.match(vendorStockProblem(136, 152) || "", /down from 152/);
  assert.equal(vendorStockProblem(137, 152), null);
  assert.equal(vendorStockProblem(160, 152), null);
  assert.equal(vendorStockProblem(4, 0), null);
});
