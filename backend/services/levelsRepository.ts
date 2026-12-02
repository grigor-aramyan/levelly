import type { Queryable } from "../db/pool";
import { createLevel, type Level } from "../domain/level";
import type { LevelStatus, PivotSide, PriceSource, Timeframe } from "../domain/types";
import type { LevelChanges } from "./engine/compute";

interface LevelRow {
  id: string;
  symbol: string;
  timeframe: Timeframe;
  price: number;
  is_type1: boolean;
  is_type2: boolean;
  pivot_side: PivotSide;
  status: LevelStatus;
  breakout_void: boolean;
  pivot_time: Date;
  confirmed_time: Date;
  atr_at_pivot: number;
  price_source: PriceSource;
}

const COLUMNS =
  "id, symbol, timeframe, price, is_type1, is_type2, pivot_side, status, breakout_void, pivot_time, confirmed_time, atr_at_pivot, price_source";

const toLevel = (row: LevelRow): Level =>
  createLevel({
    id: row.id,
    symbol: row.symbol,
    timeframe: row.timeframe,
    price: row.price,
    isType1: row.is_type1,
    isType2: row.is_type2,
    side: row.pivot_side,
    status: row.status,
    breakoutVoid: row.breakout_void,
    pivotTime: row.pivot_time,
    confirmedTime: row.confirmed_time,
    atrAtPivot: row.atr_at_pivot,
    priceSource: row.price_source,
  });

/** Loads and locks the stored levels of one symbol and timeframe for a run. */
export async function loadLevelsForUpdate(db: Queryable, symbol: string, timeframe: Timeframe): Promise<Level[]> {
  const { rows } = await db.query<LevelRow>(
    `SELECT ${COLUMNS} FROM levels WHERE symbol = $1 AND timeframe = $2 ORDER BY id FOR UPDATE`,
    [symbol, timeframe],
  );
  return rows.map(toLevel);
}

export async function listLevels(db: Queryable, filter: { symbol?: string; timeframe?: Timeframe }): Promise<Level[]> {
  const { rows } = await db.query<LevelRow>(
    `SELECT ${COLUMNS} FROM levels
     WHERE ($1::text IS NULL OR symbol = $1) AND ($2::timeframe IS NULL OR timeframe = $2)
     ORDER BY symbol, timeframe, price`,
    [filter.symbol ?? null, filter.timeframe ?? null],
  );
  return rows.map(toLevel);
}

export async function applyLevelChanges(db: Queryable, changes: LevelChanges): Promise<void> {
  if (changes.deleteIds.length > 0) {
    await db.query("DELETE FROM levels WHERE id = ANY($1::bigint[])", [changes.deleteIds]);
  }
  for (const level of changes.updates) {
    await db.query("UPDATE levels SET status = $2, breakout_void = $3, updated_at = now() WHERE id = $1", [
      level.id,
      level.status,
      level.breakoutVoid,
    ]);
  }
  for (const level of changes.inserts) {
    await db.query(
      `INSERT INTO levels (symbol, timeframe, price, is_type1, is_type2, pivot_side, status, breakout_void,
                           pivot_time, confirmed_time, atr_at_pivot, price_source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        level.symbol,
        level.timeframe,
        level.price,
        level.isType1,
        level.isType2,
        level.side,
        level.status,
        level.breakoutVoid,
        level.pivotTime,
        level.confirmedTime,
        level.atrAtPivot,
        level.priceSource,
      ],
    );
  }
}
