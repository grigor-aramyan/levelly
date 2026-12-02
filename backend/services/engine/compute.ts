import type { EngineParams } from "../../config";
import {
  createLevel,
  isBreakTracked,
  markBroken,
  pivotKey,
  voidBreakout,
  type Level,
  type NewLevelFields,
} from "../../domain/level";
import { oppositeSide, type Bar, type PivotSide, type PriceSource, type Timeframe } from "../../domain/types";
import { computeAtr } from "./atr";
import { findOppositeRejection, runCandidate, type BreakDirection, type CandidateOutcome } from "./candidate";
import { mergeLevels } from "./merge";
import { detectPivots } from "./pivots";

export interface ComputeInput {
  readonly symbol: string;
  readonly timeframe: Timeframe;
  readonly priceSource: PriceSource;
  /** Warm-up bars followed by lookback-window bars, ascending, in-window only. */
  readonly bars: readonly Bar[];
  /** Index of the first lookback-window bar in `bars`. */
  readonly windowStartIndex: number;
  /** Stored levels for this symbol and timeframe. */
  readonly stored: readonly Level[];
  readonly params: EngineParams;
}

export interface LevelChanges {
  readonly inserts: Level[];
  /** Stored levels whose status or breakout flag changed. */
  readonly updates: Level[];
  /** Stored levels that lost a merge. */
  readonly deleteIds: string[];
}

/** A pivot that can become a type-2 candidate. */
interface CandidateOrigin {
  readonly price: number;
  readonly atr: number;
  readonly side: PivotSide;
  readonly pivotTime: Date;
}

/** A high pivot can only break upward (becoming support); a low pivot only downward. */
const breakDirection = (side: PivotSide): BreakDirection => (side === "high" ? "up" : "down");

/**
 * One run of the engine for one symbol and timeframe: replays the window bars to rebuild pivots and
 * candidates, applies break transitions to stored type-1 levels, creates newly confirmed levels and
 * merges everything. Returns the storage changes; nothing is mutated.
 */
export function computeLevels(input: ComputeInput): LevelChanges {
  const { bars, params } = input;
  if (bars.length === 0) return { inserts: [], updates: [], deleteIds: [] };

  const atr = computeAtr(bars, params.atrPeriod);
  // Pivots need ATR at their own bar, so they can only start once a full ATR period exists.
  const firstIndex = Math.max(input.windowStartIndex, params.atrPeriod - 1);
  const pivotsFor = (rejectionAtr: number) =>
    firstIndex < bars.length ? detectPivots(bars, atr, firstIndex, rejectionAtr) : [];

  const newLevel = (fields: Omit<NewLevelFields, "symbol" | "timeframe" | "priceSource">) =>
    createLevel({ symbol: input.symbol, timeframe: input.timeframe, priceSource: input.priceSource, ...fields });

  /** First window bar that closes after `time`. */
  const firstBarAfter = (time: Date) => {
    const index = bars.findIndex((bar, i) => i >= input.windowStartIndex && bar.endTime > time);
    return index < 0 ? bars.length : index;
  };

  const storedType1Keys = new Set(input.stored.filter((l) => l.isType1).map(pivotKey));
  const storedType2Keys = new Set(input.stored.filter((l) => l.isType2).map(pivotKey));

  const current = new Map<string, Level>(input.stored.map((level) => [level.id!, level]));
  const freshType1: Level[] = [];
  const freshType2 = new Map<string, Level>();

  const addType2 = (level: Level) => {
    const key = pivotKey(level);
    if (!storedType2Keys.has(key) && !freshType2.has(key)) freshType2.set(key, level);
  };

  /** Type-2 levels produced by a candidate and by its opposite-direction candidate, if any. */
  const collectType2 = (origin: CandidateOrigin, outcome: CandidateOutcome) => {
    if (outcome.kind === "confirmed") {
      addType2(
        newLevel({
          price: origin.price,
          isType1: false,
          isType2: true,
          side: origin.side,
          pivotTime: origin.pivotTime,
          confirmedTime: bars[outcome.confirmIndex]!.endTime,
          atrAtPivot: origin.atr,
        }),
      );
    }
    if (outcome.kind === "no_breakout" || outcome.kind === "breakout_failed") return;

    // Opposite direction: the level needs its own ≥ T2 × ATR rejection from the new side (measured
    // from the original price with the original ATR), then every candidate rule on its own.
    const source = { price: origin.price, atr: origin.atr, direction: breakDirection(origin.side), startIndex: 0 };
    const rejectionIndex = findOppositeRejection(bars, source, outcome.breakout.firstCloseIndex, params);
    if (rejectionIndex === null) return;

    const oppositeSideOfLevel = oppositeSide(origin.side);
    const opposite = runCandidate(
      bars,
      { ...source, direction: breakDirection(oppositeSideOfLevel), startIndex: rejectionIndex + 1 },
      params,
    );
    if (opposite.kind !== "confirmed") return;
    // The opposite candidate is dropped as soon as the original confirms.
    if (outcome.kind === "confirmed" && opposite.confirmIndex >= outcome.confirmIndex) return;

    addType2(
      newLevel({
        price: origin.price,
        isType1: false,
        isType2: true,
        side: oppositeSideOfLevel,
        pivotTime: bars[rejectionIndex]!.endTime,
        confirmedTime: bars[opposite.confirmIndex]!.endTime,
        atrAtPivot: origin.atr,
      }),
    );
  };

  // Type 1: stored type-1-only levels plus newly detected ones (a stored copy wins over its re-detection).
  const type1Tracked: { level: Level; startIndex: number; fresh: boolean }[] = [];
  for (const level of input.stored) {
    if (isBreakTracked(level)) type1Tracked.push({ level, startIndex: firstBarAfter(level.confirmedTime), fresh: false });
  }
  for (const pivot of pivotsFor(params.t1RejectionAtr)) {
    const level = newLevel({
      price: pivot.price,
      isType1: true,
      isType2: false,
      side: pivot.side,
      pivotTime: bars[pivot.index]!.endTime,
      confirmedTime: bars[pivot.confirmIndex]!.endTime,
      atrAtPivot: pivot.atr,
    });
    if (!storedType1Keys.has(pivotKey(level))) {
      type1Tracked.push({ level, startIndex: pivot.confirmIndex + 1, fresh: true });
    }
  }

  for (const { level: original, startIndex, fresh } of type1Tracked) {
    const outcome = runCandidate(
      bars,
      {
        price: original.price,
        atr: original.atrAtPivot,
        direction: breakDirection(original.side),
        startIndex,
        // A stored broken level may have broken before the window; don't mistake price already
        // beyond it for a new breakout.
        requireCloseBackFirst: original.status === "broken",
      },
      params,
    );

    let level = original;
    if (outcome.kind === "breakout_failed") {
      if (level.status === "confirmed") level = voidBreakout(level);
    } else if (outcome.kind !== "no_breakout") {
      if (level.status === "confirmed") level = markBroken(level);
      // A broken type-1 level hands off a type-2 candidate for its breakout direction.
      collectType2({ price: level.price, atr: level.atrAtPivot, side: level.side, pivotTime: level.pivotTime }, outcome);
    }

    if (fresh) freshType1.push(level);
    else current.set(level.id!, level);
  }

  // Type 2 swings (3 ATR), tracked in parallel with type 1 and never de-duplicated against it.
  for (const pivot of pivotsFor(params.t2RejectionAtr)) {
    const origin: CandidateOrigin = {
      price: pivot.price,
      atr: pivot.atr,
      side: pivot.side,
      pivotTime: bars[pivot.index]!.endTime,
    };
    const outcome = runCandidate(
      bars,
      { price: origin.price, atr: origin.atr, direction: breakDirection(origin.side), startIndex: pivot.confirmIndex + 1 },
      params,
    );
    collectType2(origin, outcome);
  }

  const survivors = mergeLevels([...current.values(), ...freshType1, ...freshType2.values()], {
    mergeAtr: params.mergeAtr,
    mergeTime: bars[bars.length - 1]!.endTime,
  });

  const survivorIds = new Set(survivors.flatMap((level) => (level.id === null ? [] : [level.id])));
  const original = new Map(input.stored.map((level) => [level.id!, level]));
  return {
    inserts: survivors.filter((level) => level.id === null),
    updates: survivors.filter((level) => {
      if (level.id === null) return false;
      const before = original.get(level.id)!;
      return before.status !== level.status || before.breakoutVoid !== level.breakoutVoid;
    }),
    deleteIds: input.stored.flatMap((level) => (survivorIds.has(level.id!) ? [] : [level.id!])),
  };
}
