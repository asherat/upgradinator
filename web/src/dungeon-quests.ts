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

interface QuestProgress {
  completed: Set<number>;
  carried: Set<number>;
  unlocked: Set<number>;
}

interface StepOutside {
  stepId: number;
  zone: string;
}

function nextStepOutside(questie: QuestieDetails, questId: number, snapshot: Snapshot, dungeon: GuideDungeon, progress: QuestProgress): StepOutside | null {
  const steps = characterChainSteps(questie, questId, snapshot);
  if (steps.length - completedStepCount(steps, progress.completed) > MOST_STEPS_LEFT) {
    return null;
  }
  const next = takeableStepsAfter(questie, steps, snapshot, progress.unlocked).filter(function isNotCarried(step) {
    return !progress.carried.has(step.id);
  })[0];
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

function questProgress(snapshot: Snapshot, dungeon: GuideDungeon): QuestProgress {
  const completed = completedQuests(snapshot);
  const progress: QuestProgress = { completed: completed, carried: new Set(), unlocked: new Set(completed) };
  for (const entry of snapshot.questLog || []) {
    progress.carried.add(entry.questId);
    if (entry.complete || dungeon.questIds.indexOf(entry.questId) === -1) {
      progress.unlocked.add(entry.questId);
    }
  }
  return progress;
}

export function questsBeforeDungeon(dungeonName: string, toLevel: number, snapshot: Snapshot, questie: QuestieDetails | null): QuestsFirst {
  const dungeon = dungeonByName(dungeonName);
  if (dungeon === null || questie === null) {
    return { count: 0, places: [] };
  }
  const progress = questProgress(snapshot, dungeon);
  const parts = dungeonPartsForArea(dungeon.instance);
  const counts = new Map<string, number>();
  const countedSteps = new Set<number>();
  for (const questId of dungeon.questIds) {
    const quest = questie.quests[questId];
    if (quest === undefined || progress.completed.has(questId) || progress.carried.has(questId) || !canTakeQuest(quest, snapshot, questie) || questPickUpLevel(quest) > toLevel || !isPickedUpBeforePart(questie, questId, dungeon, parts)) {
      continue;
    }
    const next = nextStepOutside(questie, questId, snapshot, dungeon, progress);
    if (next !== null && !countedSteps.has(next.stepId)) {
      countedSteps.add(next.stepId);
      counts.set(next.zone, (counts.get(next.zone) || 0) + 1);
    }
  }
  return { count: countedSteps.size, places: placesByCount(counts) };
}
