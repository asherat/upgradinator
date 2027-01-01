import type { PriceScope } from "./types.ts";
import type { FileContents } from "./wow-folder.ts";

export interface ItemPrice {
  buyNow: number;
  listed: number;
  usual: number;
}

export interface AuctionPrices {
  prices: Record<string, ItemPrice>;
  isEmpty: boolean;
  scope: string | null;
  readFor?: PriceScope;
  downloadedAt: number;
  saleRates?: Record<string, number>;
  soldPerDay?: Record<string, number>;
  salePrices?: Record<string, number>;
  modifiedAt?: number;
}

export interface DisenchantSource {
  kind: string;
  quality: number;
  minItemLevel: number;
  maxItemLevel: number;
  amount: number;
}

export interface DisenchantMaterial {
  itemId: number;
  sources: DisenchantSource[];
}

export interface DisenchantTable {
  materials: DisenchantMaterial[];
  excluded: number[];
  modifiedAt?: number;
}

export interface AddonFiles {
  modifiedAt(addonName: string, fileName: string): Promise<number | null>;
  read(addonName: string, fileName: string): Promise<FileContents | null>;
}

export interface PriceSource {
  readPrices(files: AddonFiles, scope: PriceScope, known: AuctionPrices | null): Promise<AuctionPrices | null>;
  readDisenchants(files: AddonFiles, known: DisenchantTable | null): Promise<DisenchantTable | null>;
}
