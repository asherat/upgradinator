import "./legacy.ts";
import { QUESTIE } from "./questie.ts";
import type { QuestieDetails } from "./questie.ts";
import { dungeonByName, instancePartsNamed, questParts } from "./route.ts";
import { characterChainSteps, completedQuests, completedStepCount, questPickUpLevel, questSuitsCharacter } from "./sources.ts";
import type { GuideDungeon, Snapshot } from "./types.ts";

const MOST_STEPS_LEFT = 3;

export interface QuestsFirst {
  count: number;
  places: string[];
}

function firstStepPlace(questie: QuestieDetails, questId: number, snapshot: Snapshot, dungeon: GuideDungeon): string | null {
  const completed = completedQuests(snapshot);
  const steps = characterChainSteps(questie, questId, snapshot);
  if (steps.length - completedStepCount(steps, completed) > MOST_STEPS_LEFT) {
    return null;
  }
  const next = QUESTIE.availableSteps(steps, completed)[0];
  if (next === undefined || next.starter === null || !next.starter.zone || dungeon.areas.indexOf(next.starter.zone) !== -1) {
    return null;
  }
  return next.starter.zone;
}

function isPickedUpBeforePart(questie: QuestieDetails, questId: number, dungeon: GuideDungeon): boolean {
  if (dungeon.instance === undefined) {
    return true;
  }
  return questParts(instancePartsNamed(dungeon.instance), QUESTIE.questObjectiveSpawns(questie, questId)).pickUpBefore.name === dungeon.name;
}

function placesByCount(counts: Map<string, number>): string[] {
  return Array.from(counts.keys()).sort(function byCount(first, second) {
    return (counts.get(second) || 0) - (counts.get(first) || 0);
  });
}

export function questsBeforeDungeon(dungeonName: string, toLevel: number, snapshot: Snapshot, questie: QuestieDetails | null): QuestsFirst {
  const dungeon = dungeonByName(dungeonName);
  if (dungeon === null || questie === null) {
    return { count: 0, places: [] };
  }
  const completed = completedQuests(snapshot);
  const counts = new Map<string, number>();
  let count = 0;
  for (const questId of dungeon.questIds) {
    const quest = questie.quests[questId];
    if (quest === undefined || completed.has(questId) || !questSuitsCharacter(quest, snapshot) || questPickUpLevel(quest) > toLevel || !isPickedUpBeforePart(questie, questId, dungeon)) {
      continue;
    }
    const place = firstStepPlace(questie, questId, snapshot, dungeon);
    if (place !== null) {
      count += 1;
      counts.set(place, (counts.get(place) || 0) + 1);
    }
  }
  return { count: count, places: placesByCount(counts) };
}
