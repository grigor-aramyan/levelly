import type { Direction, LevelStatus, LevelType, PivotSide, PriceSource, Timeframe } from "./types";

/**
 * A confirmed level. Prices and ATR are integer points, times are bar close times (UTC).
 *
 * Price, pivot and ATR never change once a level exists. The only allowed changes are the
 * transitions below; merging creates new levels instead of editing old ones.
 */
export interface Level {
  /** Database id, or null for a level not yet stored. */
  readonly id: string | null;
  readonly symbol: string;
  readonly timeframe: Timeframe;
  readonly price: number;
  readonly isType1: boolean;
  readonly isType2: boolean;
  /** Side of the original pivot: `high` means the line is a wick high. */
  readonly side: PivotSide;
  readonly status: LevelStatus;
  /** Type 1 only: a failed breakout barred this level from ever breaking or becoming type 2. */
  readonly breakoutVoid: boolean;
  readonly pivotTime: Date;
  readonly confirmedTime: Date;
  readonly atrAtPivot: number;
  readonly priceSource: PriceSource;
}

export type NewLevelFields = Omit<Level, "id" | "status" | "breakoutVoid"> &
  Partial<Pick<Level, "id" | "status" | "breakoutVoid">>;

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(`Invalid level: ${message}`);
}

export function isType1Only(level: Level): boolean {
  return level.isType1 && !level.isType2;
}

export function createLevel(fields: NewLevelFields): Level {
  const level: Level = Object.freeze({
    ...fields,
    id: fields.id ?? null,
    status: fields.status ?? "confirmed",
    breakoutVoid: fields.breakoutVoid ?? false,
  });
  assert(Number.isSafeInteger(level.price) && level.price > 0, `price must be a positive integer (${level.price})`);
  assert(Number.isSafeInteger(level.atrAtPivot) && level.atrAtPivot > 0, `atrAtPivot must be a positive integer (${level.atrAtPivot})`);
  assert(level.isType1 || level.isType2, "a level needs at least one type");
  assert(level.status === "confirmed" || isType1Only(level), "only type-1-only levels can be broken");
  assert(!level.breakoutVoid || isType1Only(level), "only type-1-only levels can have a void breakout");
  assert(!(level.breakoutVoid && level.status === "broken"), "a broken level cannot have a void breakout");
  assert(level.confirmedTime >= level.pivotTime, "confirmedTime is before pivotTime");
  return level;
}

/** confirmed → broken, for a type-1 level whose breakout completed. */
export function markBroken(level: Level): Level {
  assert(isType1Only(level), "only type-1-only levels can be broken");
  assert(level.status === "confirmed", `cannot break a level with status ${level.status}`);
  assert(!level.breakoutVoid, "a level with a void breakout cannot be broken");
  return createLevel({ ...level, status: "broken" });
}

/** A type-1 level whose breakout failed: it stays confirmed but can never break. */
export function voidBreakout(level: Level): Level {
  assert(isType1Only(level), "only type-1-only levels can have a void breakout");
  assert(level.status === "confirmed", `cannot void the breakout of a level with status ${level.status}`);
  return createLevel({ ...level, breakoutVoid: true });
}

/** Whether a stored level still needs break detection and type-2 hand-off. */
export function isBreakTracked(level: Level): boolean {
  return isType1Only(level) && !level.breakoutVoid;
}

export function levelTypes(level: Level): LevelType[] {
  const types: LevelType[] = [];
  if (level.isType1) types.push("type1");
  if (level.isType2) types.push("type2");
  return types;
}

/** Output direction; type-1 levels only. */
export function levelDirection(level: Level): Direction | null {
  if (!level.isType1) return null;
  return level.side === "high" ? "rejection_down" : "rejection_up";
}

/** Identity of a detected pivot, used to recognise re-detected levels across runs. */
export function pivotKey(level: Pick<Level, "pivotTime" | "price">): string {
  return `${level.pivotTime.toISOString()}|${level.price}`;
}
