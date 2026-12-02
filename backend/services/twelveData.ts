import { config } from "../config";
import type { Timeframe } from "../domain/types";

const INTERVALS: Readonly<Record<Timeframe, string>> = {
  "15m": "15min",
  "1h": "1h",
  "4h": "4h",
};

/** Twelve Data allows at most 5000 bars per request. */
const MAX_OUTPUT_SIZE = 5000;

export interface RawBar {
  /** Bar open time, UTC. */
  readonly startTime: Date;
  readonly open: string;
  readonly high: string;
  readonly low: string;
  readonly close: string;
}

export class TwelveDataError extends Error {
  constructor(
    message: string,
    readonly code: number | string | null,
  ) {
    super(message);
    this.name = "TwelveDataError";
  }
}

interface TimeSeriesResponse {
  status?: string;
  code?: number;
  message?: string;
  values?: { datetime: string; open: string; high: string; low: string; close: string }[];
}

/** "YYYY-MM-DD HH:MM:SS" in UTC, as Twelve Data expects with `timezone=UTC`. */
function formatUtc(date: Date): string {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

function parseUtc(datetime: string): Date {
  const date = new Date(`${datetime.replace(" ", "T")}Z`);
  if (Number.isNaN(date.getTime())) throw new TwelveDataError(`Unexpected datetime "${datetime}"`, null);
  return date;
}

/**
 * Fetches all bars from `start` to `end` (UTC) in one request, oldest first. Unfiltered: may
 * include out-of-window and still-forming bars.
 */
export async function fetchTimeSeries(providerSymbol: string, timeframe: Timeframe, start: Date, end: Date): Promise<RawBar[]> {
  const url = new URL("/time_series", config.twelveData.baseUrl);
  url.search = new URLSearchParams({
    symbol: providerSymbol,
    interval: INTERVALS[timeframe],
    start_date: formatUtc(start),
    end_date: formatUtc(end),
    timezone: "UTC",
    order: "ASC",
    outputsize: String(MAX_OUTPUT_SIZE),
    apikey: config.twelveData.apiKey,
  }).toString();

  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  let body: TimeSeriesResponse;
  try {
    body = (await response.json()) as TimeSeriesResponse;
  } catch {
    throw new TwelveDataError(`Non-JSON response (HTTP ${response.status}) for ${providerSymbol} ${timeframe}`, response.status);
  }

  if (!response.ok || body.status === "error") {
    // Twelve Data answers an empty range (e.g. a weekend) with a 400 "No data is available" error.
    if (body.code === 400 && /no data/i.test(body.message ?? "")) return [];
    throw new TwelveDataError(
      `${providerSymbol} ${timeframe}: ${body.message ?? `HTTP ${response.status}`}`,
      body.code ?? response.status,
    );
  }

  const values = body.values ?? [];
  if (values.length >= MAX_OUTPUT_SIZE) {
    throw new TwelveDataError(`${providerSymbol} ${timeframe}: response hit the ${MAX_OUTPUT_SIZE}-bar limit`, null);
  }
  return values.map((v) => ({ startTime: parseUtc(v.datetime), open: v.open, high: v.high, low: v.low, close: v.close }));
}
