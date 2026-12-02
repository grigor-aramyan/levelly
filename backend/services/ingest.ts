import { config } from "../config";
import { pool } from "../db/pool";
import { classifyBarStart, lastTradingDays, MINUTE_MS, windowBounds } from "../domain/calendar";
import type { Instrument } from "../domain/instruments";
import { parsePricePoints } from "../domain/price";
import { TIMEFRAME_MINUTES, type Bar, type Timeframe } from "../domain/types";
import { getLastBarEnd } from "./barsRepository";
import { writeLog } from "./logs";
import { fetchTimeSeries } from "./twelveData";

/** In-window bars per trading day for a timeframe (48 / 12 / 3 with a 07:00–19:00 window). */
export function barsPerDay(timeframe: Timeframe): number {
  return (config.window.endMinute - config.window.startMinute) / TIMEFRAME_MINUTES[timeframe];
}

/** Start of the lookback window for a run at `now`: window open of the oldest lookback day. */
export function lookbackStart(timeframe: Timeframe, now: Date): Date {
  const days = lastTradingDays(now, config.lookbackDays[timeframe], config.holidays);
  return windowBounds(days[0]!, config.window).start;
}

/**
 * Earliest bar needed: the lookback window plus enough earlier trading days to cover the warm-up
 * bars (one extra day as a buffer for half-days).
 */
function requiredHistoryStart(timeframe: Timeframe, now: Date): Date {
  const warmupDays = Math.ceil(config.engine.warmupBars / barsPerDay(timeframe)) + 1;
  const days = lastTradingDays(now, config.lookbackDays[timeframe] + warmupDays, config.holidays);
  return windowBounds(days[0]!, config.window).start;
}

/**
 * Fetches bars from the last stored bar (or the full history when nothing recent is stored) up to
 * `now`, and keeps only closed, in-window bars on trading days, converted to integer points.
 */
export async function fetchNewBars(instrument: Instrument, timeframe: Timeframe, now: Date): Promise<Bar[]> {
  const tfMs = TIMEFRAME_MINUTES[timeframe] * MINUTE_MS;
  const lastEnd = await getLastBarEnd(pool, instrument.symbol, timeframe);
  const historyStart = requiredHistoryStart(timeframe, now);
  const from = lastEnd && lastEnd > historyStart ? lastEnd : historyStart;
  if (from.getTime() + tfMs > now.getTime()) return [];

  const raw = await fetchTimeSeries(instrument.providerSymbol, timeframe, from, now);

  const bars: Bar[] = [];
  let misaligned = 0;
  for (const r of raw) {
    const endTime = new Date(r.startTime.getTime() + tfMs);
    if (r.startTime < from || endTime > now) continue; // outside the range or still forming
    const placement = classifyBarStart(r.startTime, TIMEFRAME_MINUTES[timeframe], config.window, config.holidays);
    if (placement === "misaligned") misaligned++;
    if (placement !== "in_window") continue;
    bars.push({
      startTime: r.startTime,
      endTime,
      open: parsePricePoints(r.open, config.priceDecimals),
      high: parsePricePoints(r.high, config.priceDecimals),
      low: parsePricePoints(r.low, config.priceDecimals),
      close: parsePricePoints(r.close, config.priceDecimals),
    });
  }

  if (misaligned > 0) {
    // E.g. 4h bars starting at 08:00/12:00 instead of 07:00/11:00/15:00: they are dropped.
    await writeLog(
      "warning",
      `${instrument.symbol} ${timeframe}: dropped ${misaligned} in-window bar(s) not aligned to the trading window`,
    );
  }
  return bars;
}
