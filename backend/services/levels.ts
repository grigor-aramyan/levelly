import { pool } from "../db/pool";
import { levelDirection, levelTypes } from "../domain/level";
import type { Direction, LevelStatus, LevelType, PriceSource, Timeframe } from "../domain/types";
import { listLevels } from "./levelsRepository";

export interface LevelOutput {
  symbol: string;
  timeframe: Timeframe;
  price: number;
  types: LevelType[];
  direction?: Direction;
  status: LevelStatus;
  pivotTime: string;
  confirmedTime: string;
  atrAtPivot: number;
  priceSource: PriceSource;
}

/** Stored levels only; no calculation happens on request. */
export async function getLevels(filter: { symbol?: string; timeframe?: Timeframe }): Promise<LevelOutput[]> {
  const levels = await listLevels(pool, filter);
  return levels.map((level) => {
    const direction = levelDirection(level);
    return {
      symbol: level.symbol,
      timeframe: level.timeframe,
      price: level.price,
      types: levelTypes(level),
      ...(direction ? { direction } : {}),
      status: level.status,
      pivotTime: level.pivotTime.toISOString(),
      confirmedTime: level.confirmedTime.toISOString(),
      atrAtPivot: level.atrAtPivot,
      priceSource: level.priceSource,
    };
  });
}
