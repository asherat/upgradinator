import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./wago.ts";

export interface SimulatorProc {
  ppm?: number;
  procChance?: number;
  icdMs?: number;
}

export interface SimulatorItemEffect {
  buffId: number;
  proc?: SimulatorProc;
}

export interface SimulatorItem {
  id: number;
  phase?: number;
  unique?: boolean;
  limitCategory?: number;
  itemEffects?: SimulatorItemEffect[];
}

export interface SimulatorProcRate {
  kind: number;
  rate: number;
  icdMs?: number;
}

export interface SimulatorEnchant {
  effectId: number;
  procRate?: SimulatorProcRate;
}

interface SimulatorNpc {
  id: number;
  name?: string;
  zoneId: number;
}

export interface SimulatorDatabase {
  items: SimulatorItem[];
  enchants?: SimulatorEnchant[];
  npcs?: SimulatorNpc[];
}

const BUILD_SCRIPT = path.join(ROOT, "data", "build.py");
const SIMULATOR_CACHE = path.join(ROOT, "data", "cache", "wowsims");
const USER_AGENT = "upgradinator-data-builder";

function buildSetting(name: string): string {
  const match = fs.readFileSync(BUILD_SCRIPT, "utf8").match(new RegExp("^" + name + " = \"?([0-9a-f]+)\"?", "m"));
  if (match === null) {
    throw new Error("No " + name + " in data/build.py");
  }
  return match[1];
}

export function simulatorPhase(): number {
  return Number(buildSetting("SIMULATOR_CURRENT_PHASE"));
}

export async function simulatorDatabase(): Promise<SimulatorDatabase> {
  const commit = buildSetting("SIMULATOR_COMMIT");
  const file = path.join(SIMULATOR_CACHE, commit, "db.json");
  if (!fs.existsSync(file)) {
    const url = "https://raw.githubusercontent.com/wowsims/forever/" + commit + "/assets/database/db.json";
    const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
    if (!response.ok) {
      throw new Error("Download failed with " + response.status + ": " + url);
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, await response.text());
  }
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
