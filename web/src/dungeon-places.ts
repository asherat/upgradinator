import "./legacy.ts";
import type { QuestieDetails } from "./questie.ts";
import { instanceNameOf } from "./route.ts";

export interface DungeonEntrance {
  zone: string;
  x: number;
  y: number;
}

export function dungeonEntranceIn(questie: QuestieDetails | null, dungeonName: string | undefined): DungeonEntrance | null {
  if (questie === null || !questie.dungeonEntrances || !dungeonName) {
    return null;
  }
  const entrances = questie.dungeonEntrances;
  const instanceName = instanceNameOf(dungeonName);
  if (entrances[instanceName]) {
    return entrances[instanceName];
  }
  for (const name of Object.keys(entrances)) {
    if (name.startsWith(instanceName + ":")) {
      return entrances[name];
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
