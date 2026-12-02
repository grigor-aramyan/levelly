import type { EngineParams } from "../../config";
import { atrThreshold } from "../../domain/price";
import type { Bar } from "../../domain/types";

/** `up`: a high pivot broken upward (becomes support). `down`: a low pivot broken downward. */
export type BreakDirection = "up" | "down";

export interface CandidateSource {
  readonly price: number;
  readonly atr: number;
  readonly direction: BreakDirection;
  /** First bar index to scan (the bar after the level was confirmed). */
  readonly startIndex: number;
  /**
   * When true, closes beyond the level are ignored until one close lands on the pre-breakout side.
   * Used when replaying a level that may already have broken before the scanned bars.
   */
  readonly requireCloseBackFirst?: boolean;
}

export type DeathReason = "no_retest" | "invalidated" | "no_confirmation";

export interface Breakout {
  /** First close of the breakout run. */
  readonly firstCloseIndex: number;
  /** The close that completed the breakout (status → broken_waiting_retest). */
  readonly completeIndex: number;
  /** First close at or beyond the extension; the retest window counts from the bar after it. */
  readonly extensionIndex: number;
}

/** Where a candidate stands after the scanned bars. Candidates are never stored. */
export type CandidateOutcome =
  | { readonly kind: "no_breakout" }
  | { readonly kind: "breakout_failed"; readonly index: number }
  | { readonly kind: "live"; readonly breakout: Breakout; readonly stage: "broken_waiting_retest" | "retesting" }
  | { readonly kind: "dead"; readonly breakout: Breakout; readonly index: number; readonly reason: DeathReason }
  | {
      readonly kind: "confirmed";
      readonly breakout: Breakout;
      readonly retestIndex: number;
      readonly confirmIndex: number;
    };

type State =
  | { stage: "watching"; firstCloseIndex: number; closesBeyond: number; extensionIndex: number | null }
  | { stage: "broken_waiting_retest"; breakout: Breakout }
  | { stage: "retesting"; breakout: Breakout; retestIndex: number; wrongSideCloses: number };

/**
 * Runs the type-2 state machine for one level and direction over `bars[startIndex..]`.
 *
 * Prices are measured as distance from the level in the breakout direction, so one code path
 * serves both directions. All thresholds are `ceil(k × atr)` and inclusive.
 */
export function runCandidate(bars: readonly Bar[], source: CandidateSource, params: EngineParams): CandidateOutcome {
  const sign = source.direction === "up" ? 1 : -1;
  const beyond = (price: number) => (price - source.price) * sign;
  /** The wick that moves back toward the level after the breakout. */
  const towardWick = (bar: Bar) => (source.direction === "up" ? bar.low : bar.high);

  const extension = atrThreshold(params.breakExtensionAtr, source.atr);
  const zone = atrThreshold(params.retestZoneAtr, source.atr);
  const penetration = atrThreshold(params.invalidatePenetrationAtr, source.atr);

  let state: State = { stage: "watching", firstCloseIndex: -1, closesBeyond: 0, extensionIndex: null };
  let armed = !source.requireCloseBackFirst;

  for (let i = Math.max(source.startIndex, 0); i < bars.length; i++) {
    const bar = bars[i]!;
    const close = beyond(bar.close);

    switch (state.stage) {
      case "watching": {
        // Closes exactly at the level are skipped; a close on the wrong side resets the run.
        if (close === 0) break;
        if (close < 0) {
          armed = true;
          state = { stage: "watching", firstCloseIndex: -1, closesBeyond: 0, extensionIndex: null };
          break;
        }
        if (!armed) break;
        const firstCloseIndex: number = state.closesBeyond === 0 ? i : state.firstCloseIndex;
        const closesBeyond: number = state.closesBeyond + 1;
        const extensionIndex: number | null = state.extensionIndex ?? (close >= extension ? i : null);
        if (closesBeyond < params.breakCloses) {
          state = { stage: "watching", firstCloseIndex, closesBeyond, extensionIndex };
          break;
        }
        // The run does not slide: if none of its first closes reached the extension, the level is void.
        if (extensionIndex === null) return { kind: "breakout_failed", index: i };
        state = { stage: "broken_waiting_retest", breakout: { firstCloseIndex, completeIndex: i, extensionIndex } };
        break;
      }

      case "broken_waiting_retest": {
        const breakout: Breakout = state.breakout;
        if (i - breakout.extensionIndex > params.retestWindowBars) {
          return { kind: "dead", breakout, index: i - 1, reason: "no_retest" };
        }
        if (close <= -penetration) return { kind: "dead", breakout, index: i, reason: "invalidated" };
        if (beyond(towardWick(bar)) > zone) break;
        // The retest bar is bar 1 of the confirmation window and may confirm on its own close.
        if (close >= zone) return { kind: "confirmed", breakout, retestIndex: i, confirmIndex: i };
        state = { stage: "retesting", breakout, retestIndex: i, wrongSideCloses: 0 };
        break;
      }

      case "retesting": {
        const { breakout, retestIndex }: { breakout: Breakout; retestIndex: number } = state;
        if (i - retestIndex + 1 > params.confirmWindowBars) {
          return { kind: "dead", breakout, index: i - 1, reason: "no_confirmation" };
        }
        if (close <= -penetration) return { kind: "dead", breakout, index: i, reason: "invalidated" };
        if (close >= zone) return { kind: "confirmed", breakout, retestIndex, confirmIndex: i };
        // Consecutive wrong-side closes count only after the retest bar; closes at the level are skipped.
        const wrongSideCloses: number = close < 0 ? state.wrongSideCloses + 1 : close > 0 ? 0 : state.wrongSideCloses;
        if (wrongSideCloses >= params.invalidateCloses) {
          return { kind: "dead", breakout, index: i, reason: "invalidated" };
        }
        state = { stage: "retesting", breakout, retestIndex, wrongSideCloses };
        break;
      }
    }
  }

  if (state.stage === "watching") return { kind: "no_breakout" };
  return { kind: "live", breakout: state.breakout, stage: state.stage };
}

/**
 * Finds the bar that gives an opposite-direction candidate its own rejection: the first close at
 * or beyond `ceil(T2 × atr)` from the level in the original breakout direction, from `fromIndex`.
 */
export function findOppositeRejection(
  bars: readonly Bar[],
  source: CandidateSource,
  fromIndex: number,
  params: EngineParams,
): number | null {
  const sign = source.direction === "up" ? 1 : -1;
  const threshold = atrThreshold(params.t2RejectionAtr, source.atr);
  for (let i = fromIndex; i < bars.length; i++) {
    if ((bars[i]!.close - source.price) * sign >= threshold) return i;
  }
  return null;
}
