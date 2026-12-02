export const TIMEFRAMES = ["15m", "1h", "4h"] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];

export const TIMEFRAME_MINUTES: Readonly<Record<Timeframe, number>> = {
  "15m": 15,
  "1h": 60,
  "4h": 240,
};

export function isTimeframe(value: unknown): value is Timeframe {
  return typeof value === "string" && (TIMEFRAMES as readonly string[]).includes(value);
}

export type PriceSource = "bid" | "mid";

/** A closed, in-window bar. Prices are integer points; times are UTC. */
export interface Bar {
  readonly startTime: Date;
  /** Close time of the bar (start + timeframe). */
  readonly endTime: Date;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly close: number;
}

/** `high`: the line is the bar's high (resistance). `low`: the line is the bar's low (support). */
export type PivotSide = "high" | "low";

export function oppositeSide(side: PivotSide): PivotSide {
  return side === "high" ? "low" : "high";
}

export type Direction = "rejection_up" | "rejection_down";

/** Stored and output status of a confirmed level. Candidate stages are internal to the engine. */
export type LevelStatus = "confirmed" | "broken";

export type LevelType = "type1" | "type2";
