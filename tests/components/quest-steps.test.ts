import { expect, test } from "vitest";
import { mount } from "@vue/test-utils";
import QuestSteps from "../../web/src/components/QuestSteps.vue";
import { state } from "../../web/src/state.ts";
import type { Snapshot } from "../../web/src/types.ts";

const SNAPSHOT: Snapshot = { level: 43, className: "Druid", factionType: "HORDE", ruleset: "Normal", equipment: {}, professions: [], reputations: {} };

test("without QuestieDB a quest pick names its quest and says nothing more, since the notices already say what's missing", function questWithoutQuestie() {
  state.questie = null;
  const view = mount(QuestSteps, { props: { questId: 100, questName: "Desert Quest", snapshot: SNAPSHOT } });
  expect(view.text()).toBe("Quest: Desert Quest");
  expect(view.find("a").attributes("href")).toBe("https://www.wowhead.com/forever/quest=100");
});
