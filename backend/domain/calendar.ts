import type { TradingWindow } from "../config";

export const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export function utcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function startOfUtcDay(date: Date): Date {
  return new Date(Math.floor(date.getTime() / DAY_MS) * DAY_MS);
}

/** Weekdays that are not holidays. Half-days count as trading days. */
export function isTradingDay(date: Date, holidays: ReadonlySet<string>): boolean {
  const weekday = date.getUTCDay();
  return weekday !== 0 && weekday !== 6 && !holidays.has(utcDateKey(date));
}

/**
 * The last `count` trading days up to and including the day of `until` (counted when it is a
 * trading day, even if partial), oldest first, as UTC midnights.
 */
export function lastTradingDays(until: Date, count: number, holidays: ReadonlySet<string>): Date[] {
  const days: Date[] = [];
  let day = startOfUtcDay(until);
  while (days.length < count) {
    if (isTradingDay(day, holidays)) days.unshift(day);
    day = new Date(day.getTime() - DAY_MS);
  }
  return days;
}

export function windowBounds(day: Date, window: TradingWindow): { start: Date; end: Date } {
  const midnight = startOfUtcDay(day).getTime();
  return {
    start: new Date(midnight + window.startMinute * MINUTE_MS),
    end: new Date(midnight + window.endMinute * MINUTE_MS),
  };
}

/** Classifies a bar start for storage: in-window, aligned to the window grid, on a trading day. */
export function classifyBarStart(
  start: Date,
  timeframeMinutes: number,
  window: TradingWindow,
  holidays: ReadonlySet<string>,
): "in_window" | "misaligned" | "out_of_window" {
  if (!isTradingDay(start, holidays)) return "out_of_window";
  const { start: windowStart, end: windowEnd } = windowBounds(start, window);
  const end = start.getTime() + timeframeMinutes * MINUTE_MS;
  if (start < windowStart || end > windowEnd.getTime()) return "out_of_window";
  const offset = (start.getTime() - windowStart.getTime()) / MINUTE_MS;
  return offset % timeframeMinutes === 0 ? "in_window" : "misaligned";
}
