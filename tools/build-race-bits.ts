import { latestBuild, wagoTable } from "./wago.ts";
import type { WagoRow } from "./wago.ts";
import { writePublicData } from "./public-data.ts";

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

async function main(): Promise<void> {
  const build = await latestBuild();
  const bits = raceBits(await wagoTable("ChrRaces", build));
  writePublicData("race-bits.js", { FOREVER_RACE_BITS: bits });
  console.log("Build " + build + ": race bits for " + Object.keys(bits).length + " playable races");
}

if (import.meta.main) {
  main().catch(function report(error) {
    console.error(error);
    process.exit(1);
  });
}
