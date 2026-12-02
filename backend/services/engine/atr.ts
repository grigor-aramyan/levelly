import type { Bar } from "../../domain/types";

/**
 * ATR as an SMA of true range, rounded to whole points, for every bar (null until `period` bars exist).
 * Bars are in-window only, so at a day gap the true range runs against the previous stored close.
 * The value at index i includes bar i's own true range.
 */
export function computeAtr(bars: readonly Bar[], period: number): (number | null)[] {
  const result: (number | null)[] = [];
  const trueRanges: number[] = [];
  let sum = 0;

  bars.forEach((bar, i) => {
    const prevClose = i > 0 ? bars[i - 1]!.close : null;
    const tr = prevClose === null ? bar.high - bar.low : Math.max(bar.high, prevClose) - Math.min(bar.low, prevClose);
    trueRanges.push(tr);
    sum += tr;
    if (i >= period) sum -= trueRanges[i - period]!;
    result.push(i >= period - 1 ? Math.round(sum / period) : null);
  });

  return result;
}
