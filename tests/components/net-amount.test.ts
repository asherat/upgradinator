import { expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import NetAmount from "../../web/src/components/NetAmount.vue";

function net(copper: number) {
  return mount(NetAmount, { props: { copper: copper }, slots: { default: "net " }, global: { stubs: { MoneyAmount: true } } });
}

test("gold spent in the end shows after its label", function spends() {
  const view = net(6320);
  expect(view.text()).toBe("net");
  expect(view.find("money-amount-stub").attributes("copper")).toBe("6320");
  expect(view.find(".gain-positive").exists()).toBe(false);
});

test("gold earned in the end shows in green as money back, without a minus sign or the label", function earns() {
  const view = net(-3727.4);
  expect(view.find(".gain-positive").text()).toBe("+ back");
  expect(view.text()).toBe("+ back");
  expect(view.find("money-amount-stub").attributes("copper")).toBe("3727");
});

test("less than half a copper earned is no gain", function breaksEven() {
  expect(net(-0.4).find(".gain-positive").exists()).toBe(false);
});
