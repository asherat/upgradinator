import { expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import MoneyOrUnknown from "../../web/src/components/MoneyOrUnknown.vue";

function amount(copper: number, missing: boolean) {
  return mount(MoneyOrUnknown, { props: { copper: copper, missing: missing }, global: { stubs: { MoneyAmount: true } } });
}

test("a priced amount shows only the money", function pricedAmount() {
  const view = amount(1250, false);
  expect(view.find("money-amount-stub").attributes("copper")).toBe("1250");
  expect(view.text()).toBe("");
});

test("an amount with some parts unpriced says so after the money", function partlyUnpriced() {
  const view = amount(1250, true);
  expect(view.find("money-amount-stub").attributes("copper")).toBe("1250");
  expect(view.find(".muted").text()).toBe("+ unpriced");
});

test("an amount with nothing priced says there is no price", function nothingPriced() {
  const view = amount(0, true);
  expect(view.find("money-amount-stub").exists()).toBe(false);
  expect(view.text()).toBe("no price");
});
