import "./globals.ts";
import { defaultSettings, state } from "../../web/src/state.ts";
import type { PlannerState } from "../../web/src/state.ts";
import { forgetAllEntries } from "../../web/src/keyed-cache.ts";
import type { Character, Item, Snapshot } from "../../web/src/types.ts";

interface PlannerSetUp {
  character: Character;
  snapshot: Snapshot;
  state: PlannerState;
}

export function resetPlanner(items?: Item[] | null, characterOverrides?: Partial<Character>): PlannerSetUp {
  window.FOREVER_ITEMS = items || [];
  window.FOREVER_VENDOR_LIMITS = {};
  window.FOREVER_ELITE_QUEST_IDS = [];
  window.FOREVER_LATER_ITEMS = undefined;
  window.FOREVER_ITEM_SCAN = undefined;
  window.FOREVER_ENCHANTS = undefined;
  forgetAllEntries();
  state.settings = defaultSettings();
  state.snapshots = {};
  state.addonCharacters = null;
  state.tsm = null;
  state.questie = null;
  state.inventory = null;
  state.folderNeedsPermission = false;
  state.folderRead = false;
  state.wowFolderConnected = false;
  const character: Character = Object.assign({ slug: "test-hero", displayName: "Test Hero", hiddenItemIds: [] }, characterOverrides);
  state.settings.characters.push(character);
  state.settings.selectedCharacterSlug = character.slug;
  const snapshot: Snapshot = {
    level: 43, className: "Druid", factionType: "HORDE", ruleset: "Normal",
    talentSpecs: ["druid-feral-cat"], equipment: {}, completedQuestIds: [], professions: [], reputations: {}
  };
  state.snapshots[character.slug] = snapshot;
  return { character: character, snapshot: snapshot, state: state };
}
