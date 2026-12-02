import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { TIMEFRAMES, TIMEFRAME_MINUTES, type Timeframe } from "./domain/types";

const envFile = resolve(process.cwd(), ".env");
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

function readString(name: string, fallback?: string): string {
  const value = process.env[name]?.trim();
  if (value === undefined || value === "") {
    if (fallback !== undefined) return fallback;
    throw new Error(`Missing required env var ${name}`);
  }
  return value;
}

function readNumber(name: string, opts: { integer?: boolean; min?: number; fallback?: string } = {}): number {
  const raw = readString(name, opts.fallback);
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`Env var ${name} must be a number, got "${raw}"`);
  if (opts.integer && !Number.isInteger(value)) throw new Error(`Env var ${name} must be an integer, got "${raw}"`);
  if (opts.min !== undefined && value < opts.min) throw new Error(`Env var ${name} must be >= ${opts.min}, got ${value}`);
  return value;
}

/** Parses "HH:MM" into minutes after UTC midnight. */
function readTimeOfDay(name: string): number {
  const raw = readString(name);
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw);
  if (!match) throw new Error(`Env var ${name} must be HH:MM, got "${raw}"`);
  return Number(match[1]) * 60 + Number(match[2]);
}

function readDateList(name: string): ReadonlySet<string> {
  const raw = process.env[name]?.trim() ?? "";
  const dates = raw === "" ? [] : raw.split(",").map((d) => d.trim());
  for (const date of dates) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
      throw new Error(`Env var ${name} has an invalid date "${date}" (expected YYYY-MM-DD)`);
    }
  }
  return new Set(dates);
}

function readPriceSource(): "bid" | "mid" {
  const value = readString("PRICE_SOURCE");
  if (value !== "bid" && value !== "mid") throw new Error(`PRICE_SOURCE must be "bid" or "mid", got "${value}"`);
  return value;
}

export interface EngineParams {
  t1RejectionAtr: number;
  t2RejectionAtr: number;
  mergeAtr: number;
  breakCloses: number;
  breakExtensionAtr: number;
  retestZoneAtr: number;
  retestWindowBars: number;
  confirmWindowBars: number;
  invalidatePenetrationAtr: number;
  invalidateCloses: number;
  atrPeriod: number;
  warmupBars: number;
}

export interface TradingWindow {
  /** Minutes after UTC midnight. */
  startMinute: number;
  endMinute: number;
}

function loadConfig() {
  const engine: EngineParams = {
    t1RejectionAtr: readNumber("T1_REJECTION_ATR", { min: 0 }),
    t2RejectionAtr: readNumber("T2_REJECTION_ATR", { min: 0 }),
    mergeAtr: readNumber("MERGE_ATR", { min: 0 }),
    breakCloses: readNumber("BREAK_CLOSES", { integer: true, min: 1 }),
    breakExtensionAtr: readNumber("BREAK_EXTENSION_ATR", { min: 0 }),
    retestZoneAtr: readNumber("RETEST_ZONE_ATR", { min: 0 }),
    retestWindowBars: readNumber("RETEST_WINDOW_BARS", { integer: true, min: 1 }),
    confirmWindowBars: readNumber("CONFIRM_WINDOW_BARS", { integer: true, min: 1 }),
    invalidatePenetrationAtr: readNumber("INVALIDATE_PENETRATION_ATR", { min: 0 }),
    invalidateCloses: readNumber("INVALIDATE_CLOSES", { integer: true, min: 1 }),
    atrPeriod: readNumber("ATR_PERIOD", { integer: true, min: 1 }),
    warmupBars: readNumber("WARMUP_BARS", { integer: true, min: 0 }),
  };
  if (engine.warmupBars < engine.atrPeriod) {
    throw new Error(`WARMUP_BARS (${engine.warmupBars}) must be at least ATR_PERIOD (${engine.atrPeriod})`);
  }

  const window: TradingWindow = {
    startMinute: readTimeOfDay("WINDOW_START_UTC"),
    endMinute: readTimeOfDay("WINDOW_END_UTC"),
  };
  const windowLength = window.endMinute - window.startMinute;
  if (windowLength <= 0) throw new Error("WINDOW_END_UTC must be after WINDOW_START_UTC");
  for (const tf of TIMEFRAMES) {
    if (windowLength % TIMEFRAME_MINUTES[tf] !== 0) {
      throw new Error(`Trading window length must be a whole number of ${tf} bars`);
    }
  }

  const lookbackDays: Record<Timeframe, number> = {
    "15m": readNumber("LOOKBACK_15M", { integer: true, min: 1 }),
    "1h": readNumber("LOOKBACK_1H", { integer: true, min: 1 }),
    "4h": readNumber("LOOKBACK_4H", { integer: true, min: 1 }),
  };

  return Object.freeze({
    port: readNumber("PORT", { integer: true, min: 0, fallback: "3000" }),
    databaseUrl: readString("DATABASE_URL"),
    twelveData: Object.freeze({
      apiKey: readString("TWELVE_DATA_API_KEY"),
      baseUrl: readString("TWELVE_DATA_BASE_URL", "https://api.twelvedata.com"),
    }),
    priceSource: readPriceSource(),
    priceDecimals: readNumber("PRICE_DECIMALS", { integer: true, min: 0 }),
    window: Object.freeze(window),
    holidays: readDateList("HOLIDAYS"),
    lookbackDays: Object.freeze(lookbackDays),
    engine: Object.freeze(engine),
  });
}

/** Loaded and validated once at startup; the process exits if anything is missing or invalid. */
export const config = loadConfig();
export type Config = typeof config;
