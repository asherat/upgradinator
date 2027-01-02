import { beforeEach, expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { Item } from "../../web/src/types.ts";
import type { OptionKind, RowPrice } from "../../web/src/ui/upgrade-card.ts";

const calls = vi.hoisted(function sharedCalls() {
  const skipped: string[] = [];
  const shared: { picked: boolean; toggled: number; hidden: number; skipped: string[]; goldShort: number | null; prices: RowPrice[] | null; setBreak: string; offPath: string; training: string; patternReputation: string } = { picked: false, toggled: 0, hidden: 0, skipped: skipped, goldShort: null, prices: null, setBreak: "", offPath: "Requires Warsong Outriders - Exalted (you're Neutral)", training: "", patternReputation: "" };
  return shared;
});

vi.mock("../../web/src/ui/upgrade-card.ts", function upgradeCardMock() {
  return {
    comparisonTooltip: function tooltip() { return { title: "", titleClass: "", subtitle: "", lines: [] }; },
    gainView: function gain() { return { share: "+10.4%", amount: "+92.2 attack power", className: "upgrade-gain gain-positive" }; },
    goldShortOf: function goldShort() { return calls.goldShort; },
    missingReputationText: function reputation() { return ""; },
    patternReputationText: function patternReputation() { return calls.patternReputation; },
    offPathProblem: function problem() { return { kind: "reputation" }; },
    reachProblemText: function offPath(problem: unknown) {
      if (problem === null) {
        return "";
      }
      return calls.offPath;
    },
    optionSubtitle: function subtitle() { return "Mace · level 47"; },
    routeBadge: function badge() { return null; },
    rowPrices: function prices() { return calls.prices || [{ key: "auction", label: "AH", copper: 939900, note: "", title: "About 1g 2s per attack power" }]; },
    auctionOnlyText: function auctionOnly() { return ""; },
    weaponTrainingText: function training() { return calls.training; },
    setBreakText: function setBreak() { return calls.setBreak; }
  };
});
vi.mock("../../web/src/craft-access.ts", function craftAccessMock() {
  return { firstCraftSource: function craft() { return null; } };
});
vi.mock("../../web/src/quest-access.ts", function questAccessMock() {
  return { questLogQuests: function carried() { return []; } };
});
vi.mock("../../web/src/source-costs.ts", function sourceCostsMock() {
  return { questMaterialsPrice: function mats() { return null; } };
});
vi.mock("../../web/src/sources.ts", function sourcesMock() {
  return {
    isOwnedSource: function owned() { return false; },
    skippableDungeons: function dungeons() { return ["Zul'Farrak"]; },
    unskippedSources: function sources() { return []; }
  };
});
vi.mock("../../web/src/ui/gear-plan.ts", function gearPlanMock() {
  return {
    isPicked: function picked() { return calls.picked; },
    togglePick: function toggle() { calls.toggled += 1; }
  };
});
vi.mock("../../web/src/ui/not-interested.ts", function notInterestedMock() {
  return {
    hideItem: function hide() { calls.hidden += 1; },
    skipDungeon: function skip(name: string) { calls.skipped.push(name); }
  };
});
vi.mock("../../web/src/upgrades.ts", function upgradesMock() {
  return { isCountedDungeon: function counted() { return true; }, sourceOnPath: function onPath() { return null; }, freeSourceOnPath: function freeOnPath() { return null; }, suffixNameOf: function noSuffix() { return ""; } };
});
vi.mock("../../web/src/scoring.ts", function scoringMock() {
  return { activeSpec: function spec() { return "feral-cat"; }, specPreset: function preset() { return { unit: "attack power" }; } };
});
vi.mock("../../web/src/state.ts", function stateMock() {
  return { state: {} };
});
vi.mock("../../web/src/prices.ts", function pricesMock() {
  return { formatMoney: function money() { return "33g 68s 31c"; } };
});

const UpgradeOption = (await import("../../web/src/components/UpgradeOption.vue")).default;

beforeEach(function resetCalls() {
  calls.picked = false;
  calls.toggled = 0;
  calls.hidden = 0;
  calls.skipped.length = 0;
  calls.goldShort = null;
  calls.prices = null;
  calls.training = "";
  calls.setBreak = "";
  calls.patternReputation = "";
});

function itemFixture(): Item {
  return { id: 1, name: "Taran Icebreaker", quality: "EPIC", slot: "", itemSubclass: "", stats: {}, effects: [] };
}

function row(kind: OptionKind) {
  return mount(UpgradeOption, {
    props: {
      kind: kind,
      candidate: { item: itemFixture(), availableLevel: 47, routeLeg: null, gain: 92.2 },
      character: { slug: "test", displayName: "Test" },
      snapshot: { level: 45, className: "Druid", factionType: "HORDE", ruleset: "Normal", equipment: {}, professions: [], reputations: {} },
      slotDefinition: { key: "MAIN_HAND", label: "Main hand", column: "bottom", itemSlots: [] }
    },
    global: { stubs: { ItemIcon: true, WowheadLink: true, SourceLine: true, ComparisonTooltip: true, MoneyAmount: true } }
  });
}

test("a best upgrade shows its gain as a share of your gear, its price short, and no label", function bestRow() {
  const view = row("best");
  expect(view.find(".upgrade-gain strong").text()).toBe("+10.4%");
  expect(view.find(".upgrade-gain small").text()).toBe("+92.2 attack power");
  const price = view.find(".upgrade-price");
  expect(price.attributes("title")).toBe("About 1g 2s per attack power");
  expect(price.find("money-amount-stub").attributes("copper")).toBe("939900");
  expect(price.find("money-amount-stub").attributes("short")).toBe("true");
  expect(view.find(".upgrade-pill").exists()).toBe(false);
  expect(view.find(".upgrade-meta").text()).toBe("Mace · level 47");
});

test("each price keeps label and amount on one line, with a note like any suffix on its own line under it", function priceLines() {
  calls.prices = [{ key: "auction", label: "AH", copper: 8545, note: "any suffix", title: "" }, { key: "craft", label: "Craft", copper: 8240, note: "", title: "" }];
  const prices = row("quicker").findAll(".upgrade-price");
  expect(prices.length).toBe(2);
  expect(prices[0].find(".upgrade-price-amount").text()).toBe("AH");
  expect(prices[0].find(".upgrade-price-amount money-amount-stub").attributes("copper")).toBe("8545");
  expect(prices[0].find(".upgrade-price-note").text()).toBe("any suffix");
  expect(prices[0].find(".upgrade-price-amount .upgrade-price-note").exists()).toBe(false);
  expect(prices[1].find(".upgrade-price-note").exists()).toBe(false);
});

test("what a quest's items cost shows as a Mats price beside the others", function questMaterialsPriceRow() {
  calls.prices = [{ key: "quest", label: "Mats", copper: 12000, note: "", title: "What the items the quest asks for cost" }];
  const price = row("best").find(".upgrade-price");
  expect(price.find(".upgrade-price-amount").text()).toBe("Mats");
  expect(price.find(".upgrade-price-amount money-amount-stub").attributes("copper")).toBe("12000");
  expect(price.attributes("title")).toBe("What the items the quest asks for cost");
});

test("a quicker option says so", function quickerRow() {
  expect(row("quicker").find(".upgrade-pill").text()).toBe("Quicker");
  expect(row("onTheWay").find(".upgrade-pill").text()).toBe("On your way");
});

test("the quicker and on-your-way badges say what they mean on hover", function explainsPills() {
  expect(row("quicker").find(".upgrade-pill").attributes("title")).toBe("A smaller gain that's easier to get");
  expect(row("onTheWay").find(".upgrade-pill").attributes("title")).toBe("Free, from a quest or drop on your leveling path");
});

test("the button or the row adds it to the plan, while not interested and skip only do their own thing", async function picking() {
  const view = row("best");
  expect(view.find(".pick-toggle").attributes("aria-label")).toBe("Add Taran Icebreaker to your plan");
  await view.find(".pick-toggle").trigger("click");
  await view.find(".upgrade-option").trigger("click");
  expect(calls.toggled).toBe(2);
  const buttons = view.findAll(".upgrade-more button");
  expect(buttons.map(function labelOf(button) { return button.attributes("aria-label"); })).toEqual(["Not interested in Taran Icebreaker", "Skip Zul'Farrak"]);
  await buttons[0].trigger("click");
  await buttons[1].trigger("click");
  expect(calls.hidden).toBe(1);
  expect(calls.skipped).toEqual(["Zul'Farrak"]);
  expect(calls.toggled).toBe(2);
});

test("a picked row is marked and its button says it's in your plan", function pickedRow() {
  calls.picked = true;
  const view = row("best");
  expect(view.find(".upgrade-option").classes()).toContain("is-picked");
  expect(view.find(".pick-toggle").attributes("aria-pressed")).toBe("true");
  expect(view.find(".pick-toggle").attributes("aria-label")).toBe("Taran Icebreaker is in your plan");
});

test("a pick you can't reach says why, offers only Remove, and no hidden actions", function offPathRow() {
  const view = row("offPath");
  expect(view.find(".upgrade-option").classes()).toContain("is-off-path");
  expect(view.find(".upgrade-off-path-note").text()).toBe("Requires Warsong Outriders - Exalted (you're Neutral)");
  expect(view.find(".pick-toggle").attributes("aria-label")).toBe("Remove Taran Icebreaker from your plan");
  expect(view.find(".upgrade-more").exists()).toBe(false);
});

test("an upgrade that costs more than you have gets a warning with the amount", function tooExpensive() {
  calls.goldShort = 336831;
  const warning = row("best").find(".upgrade-too-expensive");
  expect(warning.attributes("title")).toBe("More than the 33g 68s 31c you have");
  expect(warning.text()).toBe("More than the 33g 68s 31c you have");
});

test("a weapon of a type the character hasn't trained stays suggested and says to train it first", function trainingNote() {
  expect(row("best").find(".upgrade-notes").exists()).toBe(false);
  calls.training = "Train Staves first";
  const view = row("best");
  const note = view.find(".upgrade-notes .upgrade-requirement");
  expect(note.text()).toBe("Train Staves first");
  expect(view.find(".pick-toggle").attributes("aria-label")).toBe("Add Taran Icebreaker to your plan");
});

test("a craft whose Favor pattern needs a standing you don't have yet says so under the row", function patternStandingNote() {
  calls.patternReputation = "Pattern: Requires Durotar Supply and Logistics - Honored (you're Friendly)";
  expect(row("best").find(".upgrade-notes .upgrade-requirement").text()).toBe("Pattern: Requires Durotar Supply and Logistics - Honored (you're Friendly)");
});

test("a pick that would break a set bonus you wear says so under the row, and a row that breaks none says nothing", function setBreakNote() {
  expect(row("best").find(".upgrade-set-break").exists()).toBe(false);
  calls.setBreak = "Breaks Embrace of the Viper (3 worn)";
  expect(row("best").find(".upgrade-notes .upgrade-set-break").text()).toBe("Breaks Embrace of the Viper (3 worn)");
});
