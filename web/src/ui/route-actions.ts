import "../legacy.ts";
import { chooseZone, fillEmptyLevels, removeLeg, resolveGap, startNextZoneEarlier, updateLegEnd } from "../route.ts";
import type { GapResolution } from "../route.ts";
import type { Character, Snapshot } from "../types.ts";
import { routeEditor, saveSettings, selectedPlayer, setStatus } from "../state.ts";
import { redrawPage } from "./page-redraw.ts";

function withCharacter(change: (character: Character, snapshot: Snapshot) => void): void {
  const player = selectedPlayer();
  if (player === null) {
    return;
  }
  change(player.character, player.snapshot);
  saveSettings();
  redrawPage();
}

export function pickZone(zoneName: string): void {
  withCharacter(function addZone(character, snapshot) {
    routeEditor.pendingGap = chooseZone(character, snapshot, zoneName);
    routeEditor.showAllZones = false;
  });
}

export function closeGap(resolution: GapResolution, fillerZone: string | undefined): void {
  withCharacter(function closeTheGap(character, snapshot) {
    const gap = routeEditor.pendingGap;
    routeEditor.pendingGap = null;
    if (gap !== null) {
      resolveGap(character, snapshot, gap, resolution, fillerZone);
    }
  });
}

export function cancelGap(): void {
  routeEditor.pendingGap = null;
}

export function toggleAllZones(): void {
  routeEditor.showAllZones = !routeEditor.showAllZones;
}

export function removeZone(index: number): void {
  withCharacter(function removeTheZone(character, snapshot) {
    removeLeg(character, snapshot, index);
    routeEditor.pendingGap = null;
  });
}

export function fillLevels(index: number, zoneName: string): void {
  withCharacter(function fillTheLevels(character) {
    fillEmptyLevels(character, index, zoneName);
  });
}

export function startEarlier(index: number): void {
  withCharacter(function startTheNextZone(character) {
    startNextZoneEarlier(character, index);
  });
}

export function changeLegEnd(index: number, value: string): void {
  withCharacter(function changeTheEnd(character, snapshot) {
    const removedZones = updateLegEnd(character, snapshot, index, value);
    if (removedZones.length > 0) {
      setStatus("Removed from your path, since you now level past it: " + removedZones.join(" and ") + ".", "success");
    }
  });
}
