import "./legacy.ts";
import { QUESTIE } from "./questie.ts";
import type { QuestieDetails } from "./questie.ts";
import { dungeonByName, dungeonPartsForArea, questParts } from "./route.ts";
import { canTakeQuest, characterChainSteps, completedQuests, completedStepCount, questPickUpLevel, takeableStepsAfter } from "./sources.ts";
import type { GuideDungeon, Snapshot } from "./types.ts";

const MOST_STEPS_LEFT = 3;

export interface QuestsFirst {
  count: number;
  places: string[];
}

interface StepOutside {
  stepId: number;
  zone: string;
}

function nextStepOutside(questie: QuestieDetails, questId: number, snapshot: Snapshot, dungeon: GuideDungeon, taken: Set<number>): StepOutside | null {
  const steps = characterChainSteps(questie, questId, snapshot);
  if (steps.length - completedStepCount(steps, taken) > MOST_STEPS_LEFT) {
    return null;
  }
  const next = takeableStepsAfter(questie, steps, snapshot, taken)[0];
  if (next === undefined || next.starter === null || !next.starter.zone || dungeon.areas.indexOf(next.starter.zone) !== -1) {
    return null;
  }
  return { stepId: next.id, zone: next.starter.zone };
}

function isPickedUpBeforePart(questie: QuestieDetails, questId: number, dungeon: GuideDungeon, parts: GuideDungeon[]): boolean {
  if (parts.length < 2) {
    return true;
  }
  return questParts(parts, QUESTIE.questSpawnSets(questie, questId)).pickUpBefore.name === dungeon.name;
}

function placesByCount(counts: Map<string, number>): string[] {
  return Array.from(counts.keys()).sort(function byCount(first, second) {
    return (counts.get(second) || 0) - (counts.get(first) || 0);
  });
}

function takenQuestIds(completed: Set<number>, snapshot: Snapshot): Set<number> {
  return new Set(Array.from(completed).concat(snapshot.questLogIds || []));
}

export function questsBeforeDungeon(dungeonName: string, toLevel: number, snapshot: Snapshot, questie: QuestieDetails | null): QuestsFirst {
  const dungeon = dungeonByName(dungeonName);
  if (dungeon === null || questie === null) {
    return { count: 0, places: [] };
  }
  const completed = completedQuests(snapshot);
  const taken = takenQuestIds(completed, snapshot);
  const parts = dungeonPartsForArea(dungeon.instance);
  const counts = new Map<string, number>();
  const countedSteps = new Set<number>();
  for (const questId of dungeon.questIds) {
    const quest = questie.quests[questId];
    if (quest === undefined || taken.has(questId) || !canTakeQuest(quest, snapshot, questie) || questPickUpLevel(quest) > toLevel || !isPickedUpBeforePart(questie, questId, dungeon, parts)) {
      continue;
    }
    const next = nextStepOutside(questie, questId, snapshot, dungeon, taken);
    if (next !== null && !countedSteps.has(next.stepId)) {
      countedSteps.add(next.stepId);
      counts.set(next.zone, (counts.get(next.zone) || 0) + 1);
    }
  }
  return { count: countedSteps.size, places: placesByCount(counts) };
}
