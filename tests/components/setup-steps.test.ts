import { expect, test, vi } from "vitest";
import { mount } from "@vue/test-utils";

interface ShownStep {
  key: string;
  number: number;
  isDone: boolean;
  classes: string;
  note: string;
  showsConnect: boolean;
  showsCheckAgain: boolean;
}

const shown: { readsFolders: boolean; steps: ShownStep[] } = { readsFolders: true, steps: [] };
const clicks: string[] = [];

vi.mock("../../web/src/ui/setup-steps.ts", function setupStepsMock() {
  return {
    setupStepsView: function view() {
      return shown;
    },
    checkSetupAgain: function checkAgain() {
      clicks.push("check");
    },
    connectSetupFolder: function connect() {
      clicks.push("connect");
    }
  };
});

const SetupSteps = (await import("../../web/src/components/SetupSteps.vue")).default;

function step(key: string, number: number, stepState: string, note: string): ShownStep {
  return { key: key, number: number, isDone: stepState === "done", classes: "setup-step setup-step-" + stepState, note: note, showsConnect: false, showsCheckAgain: false };
}

function hrefOf(link: { attributes(name: string): string | undefined }): string | undefined {
  return link.attributes("href");
}

function classesOf(item: { classes(): string[] }): string {
  return item.classes().join(" ");
}

test("a passed step shows a tick, the current one its number and button, and later ones wait", async function stepsMarkup() {
  const current = Object.assign(step("save", 3, "now", "No save yet."), { showsCheckAgain: true });
  shown.readsFolders = true;
  shown.steps = [step("folder", 1, "done", "Connected"), step("addon", 2, "done", "Found Upgradinator and QuestieDB"), current];
  const wrapper = mount(SetupSteps, { global: { stubs: { ProgramFilesHint: true } } });
  const items = wrapper.findAll("li");
  expect(items.map(classesOf)).toEqual(["setup-step setup-step-done", "setup-step setup-step-done", "setup-step setup-step-now"]);
  expect(items[0].find(".setup-mark svg").exists()).toBe(true);
  expect(items[2].find(".setup-mark").text()).toBe("3");
  expect(items[1].find(".setup-title").text()).toBe("Install the Upgradinator addon and QuestieDB");
  expect(items[1].findAll("a").map(hrefOf)).toEqual(["https://www.curseforge.com/wow/addons/upgradinator", "https://www.curseforge.com/wow/addons/questiedb"]);
  expect(items[2].find(".setup-title").text()).toBe("Log in a character and type /reload");
  expect(items[2].find(".setup-note").text()).toBe("No save yet.");
  expect(items[0].find("button").exists()).toBe(false);
  clicks.length = 0;
  await items[2].find("button").trigger("click");
  expect(clicks).toEqual(["check"]);
});

test("the folder step offers the connect button and the Program Files hint", async function folderStep() {
  shown.readsFolders = true;
  shown.steps = [Object.assign(step("folder", 1, "now", "Pick the World of Warcraft folder."), { showsConnect: true }), step("addon", 2, "later", ""), step("save", 3, "later", "")];
  const wrapper = mount(SetupSteps, { global: { stubs: { ProgramFilesHint: true } } });
  clicks.length = 0;
  await wrapper.find("button").trigger("click");
  expect(clicks).toEqual(["connect"]);
  expect(wrapper.find("program-files-hint-stub").exists()).toBe(true);
  expect(wrapper.findAll(".setup-note").length).toBe(1);
});

test("a browser that can't read folders is told to use Chrome or Edge instead", function noFolders() {
  shown.readsFolders = false;
  const wrapper = mount(SetupSteps, { global: { stubs: { ProgramFilesHint: true } } });
  expect(wrapper.find("ol").exists()).toBe(false);
  expect(wrapper.text()).toBe("This browser can't read folders. Use Chrome or Edge.");
});
