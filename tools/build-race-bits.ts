import { latestBuild, wagoTable } from "./wago.ts";
import type { WagoRow } from "./wago.ts";
import { writePublicData } from "./public-data.ts";

const REQUIRED_RACE_IDS = ["1", "2", "3", "4", "5", "6", "7", "8", "95", "96"];

export function raceBits(rows: WagoRow[]): Record<string, number> {
  const bits: Record<string, number> = {};
  for (const row of rows) {
    const bit = Number(row.PlayableRaceBit);
    if (bit >= 0) {
      bits[row.ID] = 2 ** bit;
    }
  }
  return bits;
}

export function missingRaces(bits: Record<string, number>): string[] {
  return REQUIRED_RACE_IDS.filter(function isMissing(raceId) {
    return bits[raceId] === undefined;
  });
}

async function main(): Promise<void> {
  const build = await latestBuild();
  const bits = raceBits(await wagoTable("ChrRaces", build));
  const missing = missingRaces(bits);
  if (missing.length > 0) {
    throw new Error("ChrRaces gives no race bit for races " + missing.join(", ") + ": race-bits.js is not written");
  }
  writePublicData("race-bits.js", { FOREVER_RACE_BITS: bits });
  console.log("Build " + build + ": race bits for " + Object.keys(bits).length + " playable races");
}

if (import.meta.main) {
  main().catch(function report(error) {
    console.error(error);
    process.exit(1);
  });
}
