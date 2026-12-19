import "./legacy.ts";
import { QUESTIE } from "./questie.ts";
import type { QuestieDetails } from "./questie.ts";
import { dungeonByName, dungeonPartsForArea, questParts } from "./route.ts";
import { canTakeQuest, characterChainSteps, completedQuests, completedStepCount, questPickUpLevel, takeableSteps } from "./sources.ts";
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

function nextStepOutside(questie: QuestieDetails, questId: number, snapshot: Snapshot, dungeon: GuideDungeon): StepOutside | null {
  const completed = completedQuests(snapshot);
  const steps = characterChainSteps(questie, questId, snapshot);
  if (steps.length - completedStepCount(steps, completed) > MOST_STEPS_LEFT) {
    return null;
  }
  const next = takeableSteps(questie, steps, snapshot)[0];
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

function carriedQuestIds(snapshot: Snapshot): Set<number> {
  return new Set(snapshot.questLogIds || []);
}

export function questsBeforeDungeon(dungeonName: string, toLevel: number, snapshot: Snapshot, questie: QuestieDetails | null): QuestsFirst {
  const dungeon = dungeonByName(dungeonName);
  if (dungeon === null || questie === null) {
    return { count: 0, places: [] };
  }
  const completed = completedQuests(snapshot);
  const carried = carriedQuestIds(snapshot);
  const parts = dungeonPartsForArea(dungeon.instance);
  const counts = new Map<string, number>();
  const countedSteps = new Set<number>();
  for (const questId of dungeon.questIds) {
    const quest = questie.quests[questId];
    if (quest === undefined || completed.has(questId) || !canTakeQuest(quest, snapshot, questie) || questPickUpLevel(quest) > toLevel || !isPickedUpBeforePart(questie, questId, dungeon, parts)) {
      continue;
    }
    const next = nextStepOutside(questie, questId, snapshot, dungeon);
    if (next !== null && !carried.has(next.stepId) && !countedSteps.has(next.stepId)) {
      countedSteps.add(next.stepId);
      counts.set(next.zone, (counts.get(next.zone) || 0) + 1);
    }
  }
  return { count: countedSteps.size, places: placesByCount(counts) };
}
