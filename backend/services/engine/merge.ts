import { createLevel, type Level } from "../../domain/level";
import { atrThreshold } from "../../domain/price";

export interface MergeOptions {
  readonly mergeAtr: number;
  /** confirmedTime of dual-tagged levels created by mixed merges: close of the run's last bar. */
  readonly mergeTime: Date;
}

/** Type-1 group: type-1 and dual-tagged levels. Type-2 group: type-2-only levels. */
const inType1Group = (level: Level) => level.isType1;
const inType2Group = (level: Level) => !level.isType1 && level.isType2;

function withinMergeRange(a: Level, b: Level, mergeAtr: number): boolean {
  return Math.abs(a.price - b.price) <= atrThreshold(mergeAtr, Math.max(a.atrAtPivot, b.atrAtPivot));
}

/** Later confirmation first, then later pivot, then higher price, so ordering is deterministic. */
function compareRecency(a: Level, b: Level): number {
  return (
    a.confirmedTime.getTime() - b.confirmedTime.getTime() ||
    a.pivotTime.getTime() - b.pivotTime.getTime() ||
    a.price - b.price
  );
}

const newer = (a: Level, b: Level) => (compareRecency(a, b) >= 0 ? a : b);

/**
 * Closest pair (a from `left`, b from `right`) within merge range. Equal distances go to the
 * oldest pair (by its newer confirmation), as clusters are processed oldest first.
 */
function closestPair(left: Level[], right: Level[], sameGroup: boolean, mergeAtr: number): [Level, Level] | null {
  let best: { pair: [Level, Level]; distance: number; age: Level } | null = null;
  for (let i = 0; i < left.length; i++) {
    for (let j = sameGroup ? i + 1 : 0; j < right.length; j++) {
      const a = left[i]!;
      const b = right[j]!;
      if (!withinMergeRange(a, b, mergeAtr)) continue;
      const distance = Math.abs(a.price - b.price);
      const age = newer(a, b);
      if (!best || distance < best.distance || (distance === best.distance && compareRecency(age, best.age) < 0)) {
        best = { pair: [a, b], distance, age };
      }
    }
  }
  return best?.pair ?? null;
}

/** Type 1 vs type 1: the newest pivot's side decides; the most extreme price in that direction wins. */
function type1Winner(a: Level, b: Level): Level {
  const latest = newer(a, b);
  if (a.price === b.price) return latest;
  if (latest.side === "high") return a.price > b.price ? a : b;
  return a.price < b.price ? a : b;
}

/** Type 2 vs type 2: the most recently confirmed wins. */
function type2Winner(a: Level, b: Level): Level {
  return newer(a, b);
}

/** Mixed: keep type 2 if it lies beyond type 1 on type 1's rejection side, else keep type 1. */
function mixedWinner(type1: Level, type2: Level): Level {
  if (type1.side === "low") return type2.price < type1.price ? type2 : type1; // rejection_up
  return type2.price > type1.price ? type2 : type1; // rejection_down
}

/**
 * Merges confirmed levels of one symbol and timeframe until no pair is within `MERGE_ATR`:
 * 1. type 1 with type 1, 2. type 2 with type 2, 3. type 1 with type 2 (mixed), repeated
 * until stable. Within each step the closest pair merges first.
 *
 * Same-type merges keep the winner and drop the loser. A mixed merge replaces both with a new,
 * unsaved dual-tagged level that takes the winner's attributes.
 */
export function mergeLevels(levels: readonly Level[], options: MergeOptions): Level[] {
  let pool = [...levels];
  const remove = (...gone: Level[]) => {
    pool = pool.filter((level) => !gone.includes(level));
  };

  const mergeSameType = (inGroup: (level: Level) => boolean, winner: (a: Level, b: Level) => Level) => {
    let merged = false;
    for (;;) {
      const group = pool.filter(inGroup);
      const pair = closestPair(group, group, true, options.mergeAtr);
      if (!pair) return merged;
      const [a, b] = pair;
      remove(winner(a, b) === a ? b : a);
      merged = true;
    }
  };

  const mergeMixed = () => {
    let merged = false;
    for (;;) {
      const pair = closestPair(pool.filter(inType1Group), pool.filter(inType2Group), false, options.mergeAtr);
      if (!pair) return merged;
      const [type1, type2] = pair;
      const winner = mixedWinner(type1, type2);
      remove(type1, type2);
      pool.push(
        createLevel({
          ...winner,
          id: null,
          isType1: true,
          isType2: true,
          status: "confirmed",
          breakoutVoid: false,
          confirmedTime: options.mergeTime,
        }),
      );
      merged = true;
    }
  };

  for (;;) {
    mergeSameType(inType1Group, type1Winner);
    mergeSameType(inType2Group, type2Winner);
    // A new dual-tagged level joins the type-1 group and may now be in range of another type-1 level.
    if (!mergeMixed()) break;
  }

  return pool;
}
