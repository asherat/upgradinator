import "./legacy.ts";
import type { QuestieDetails } from "./questie.ts";
import { dungeonByName, instanceNameOf } from "./route.ts";

export interface DungeonEntrance {
  zone: string;
  x: number;
  y: number;
}

function entranceNamed(entrances: Record<string, DungeonEntrance>, areaName: string): DungeonEntrance | null {
  if (entrances[areaName]) {
    return entrances[areaName];
  }
  for (const name of Object.keys(entrances)) {
    if (name.startsWith(areaName + ":")) {
      return entrances[name];
    }
  }
  return null;
}

function areasOf(dungeonName: string): string[] {
  const dungeon = dungeonByName(dungeonName);
  if (dungeon === null) {
    return [dungeonName];
  }
  return dungeon.areas;
}

export function dungeonEntranceIn(questie: QuestieDetails | null, dungeonName: string | undefined): DungeonEntrance | null {
  if (questie === null || !questie.dungeonEntrances || !dungeonName) {
    return null;
  }
  for (const areaName of areasOf(dungeonName)) {
    const entrance = entranceNamed(questie.dungeonEntrances, areaName);
    if (entrance !== null) {
      return entrance;
    }
  }
  return null;
}

export function guideZoneOfDungeon(dungeonName: string): string | null {
  if (!window.ZONE_GUIDE) {
    return null;
  }
  const instanceName = instanceNameOf(dungeonName);
  for (const zone of window.ZONE_GUIDE.zones) {
    for (const dungeon of zone.dungeons || []) {
      if (dungeon.name === instanceName) {
        return zone.name;
      }
    }
  }
  return null;
}

export function dungeonZoneIn(questie: QuestieDetails | null, dungeonName: string): string | null {
  const guideZone = guideZoneOfDungeon(dungeonName);
  if (guideZone !== null) {
    return guideZone;
  }
  const entrance = dungeonEntranceIn(questie, dungeonName);
  if (entrance === null || !entrance.zone) {
    return null;
  }
  return entrance.zone;
}
