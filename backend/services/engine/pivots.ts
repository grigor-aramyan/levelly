import { atrThreshold } from "../../domain/price";
import { oppositeSide, type Bar, type PivotSide } from "../../domain/types";

export interface ConfirmedPivot {
  readonly side: PivotSide;
  /** Index of the pivot bar. */
  readonly index: number;
  /** The pivot's wick extreme (high for a high pivot, low for a low pivot). */
  readonly price: number;
  readonly atr: number;
  /** Index of the bar whose wick reached the rejection threshold. */
  readonly confirmIndex: number;
}

interface SideState {
  /** First bar of the search range: the previous confirmed opposite pivot's bar, or the window start. */
  start: number;
  /** Current candidate: the most extreme bar since `start`. Pending until confirmed. */
  candidate: number | null;
}

const SIDES: readonly PivotSide[] = ["high", "low"];

/**
 * Detects confirmed swing pivots for one rejection threshold (type 1: 5 ATR, type 2 swings: 3 ATR).
 *
 * - A high pivot is the bar with the highest high since the previous confirmed low pivot's bar
 *   (or `firstIndex`); a low pivot is the mirror case. Pivots need not alternate.
 * - Only a strictly higher high (lower low) replaces a candidate.
 * - A high candidate is confirmed when a later bar's low reaches `high − ceil(k × ATR at pivot)`.
 *   If that bar also makes a higher high, the higher high is ignored.
 * - Bars before `firstIndex` (warm-up) never form pivots. `atr[i]` must be set for i ≥ firstIndex.
 */
export function detectPivots(
  bars: readonly Bar[],
  atr: readonly (number | null)[],
  firstIndex: number,
  rejectionAtr: number,
): ConfirmedPivot[] {
  const pivots: ConfirmedPivot[] = [];
  const confirmed: Record<PivotSide, Set<number>> = { high: new Set(), low: new Set() };
  const state: Record<PivotSide, SideState> = {
    high: { start: firstIndex, candidate: null },
    low: { start: firstIndex, candidate: null },
  };

  const wick = (side: PivotSide, i: number) => (side === "high" ? bars[i]!.high : bars[i]!.low);
  const moreExtreme = (side: PivotSide, a: number, b: number) => (side === "high" ? a > b : a < b);
  const atrAt = (i: number) => {
    const value = atr[i];
    if (value === null || value === undefined) throw new Error(`No ATR at bar ${i}`);
    return value;
  };
  const reachesRejection = (side: PivotSide, candidate: number, i: number) => {
    const threshold = atrThreshold(rejectionAtr, atrAt(candidate));
    return side === "high"
      ? bars[i]!.low <= bars[candidate]!.high - threshold
      : bars[i]!.high >= bars[candidate]!.low + threshold;
  };
  const extremeIndex = (side: PivotSide, from: number, to: number) => {
    let best = from;
    for (let i = from + 1; i <= to; i++) if (moreExtreme(side, wick(side, i), wick(side, best))) best = i;
    return best;
  };

  for (let i = firstIndex; i < bars.length; i++) {
    const confirmedByThisBar = new Set<PivotSide>();

    // 1. Confirm pending candidates with bars up to i. Confirming one side restarts the opposite
    //    side's search at the new pivot, which can expose an already-reached confirmation, so loop.
    let changed = true;
    while (changed) {
      changed = false;
      for (const side of SIDES) {
        const s = state[side];
        if (s.candidate === null || confirmed[side].has(s.candidate)) continue;

        let confirmIndex = -1;
        for (let j = s.candidate + 1; j <= i; j++) {
          if (reachesRejection(side, s.candidate, j)) {
            confirmIndex = j;
            break;
          }
        }
        if (confirmIndex < 0) continue;

        confirmed[side].add(s.candidate);
        pivots.push({
          side,
          index: s.candidate,
          price: wick(side, s.candidate),
          atr: atrAt(s.candidate),
          confirmIndex,
        });
        if (confirmIndex === i) confirmedByThisBar.add(side);

        const opposite = state[oppositeSide(side)];
        opposite.start = s.candidate;
        opposite.candidate = extremeIndex(oppositeSide(side), opposite.start, i);
        changed = true;
      }
    }

    // 2. Bar i becomes the candidate if it is strictly more extreme, unless it just confirmed
    //    that side's candidate (its own extreme is then ignored).
    for (const side of SIDES) {
      if (confirmedByThisBar.has(side)) continue;
      const s = state[side];
      if (s.candidate === null || moreExtreme(side, wick(side, i), wick(side, s.candidate))) s.candidate = i;
    }
  }

  return pivots.sort((a, b) => a.confirmIndex - b.confirmIndex || a.index - b.index);
}
