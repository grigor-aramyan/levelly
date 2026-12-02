import { config } from "../config";
import { withAdvisoryLock, withTransaction } from "../db/pool";
import { isTradingDay } from "../domain/calendar";
import { INSTRUMENTS, type Instrument } from "../domain/instruments";
import { TIMEFRAMES, type Bar, type Timeframe } from "../domain/types";
import { loadBarsForRun, upsertBars } from "./barsRepository";
import { computeLevels } from "./engine/compute";
import { fetchNewBars, lookbackStart } from "./ingest";
import { applyLevelChanges, loadLevelsForUpdate } from "./levelsRepository";
import { logError, writeLog } from "./logs";

export type RunMode = "fetch" | "compute";

/** Arbitrary constant key for the Postgres advisory lock that serialises runs. */
const RUN_LOCK_KEY = 7_465_001;

/**
 * One scheduled run. `fetch` (07:05) only stores new bars; `compute` (11:05, 15:05, 19:05) also
 * recalculates levels. Each instrument is one transaction across all timeframes, so API readers see
 * either the previous run's levels or the new ones for that instrument.
 */
export async function runCycle(mode: RunMode, now: Date = new Date()): Promise<void> {
  if (!isTradingDay(now, config.holidays)) return;

  const ran = await withAdvisoryLock(RUN_LOCK_KEY, async () => {
    for (const instrument of INSTRUMENTS) {
      try {
        await runInstrument(instrument, mode, now);
      } catch (error) {
        await logError(`${mode} run failed for ${instrument.symbol}`, error);
      }
    }
  });
  if (!ran) await writeLog("warning", `${mode} run skipped: another run is still in progress`);
}

async function runInstrument(instrument: Instrument, mode: RunMode, now: Date): Promise<void> {
  // Network first, so the transaction stays short.
  const fetched = new Map<Timeframe, Bar[]>();
  for (const timeframe of TIMEFRAMES) {
    fetched.set(timeframe, await fetchNewBars(instrument, timeframe, now));
  }

  await withTransaction(async (client) => {
    for (const timeframe of TIMEFRAMES) {
      await upsertBars(client, instrument.symbol, timeframe, fetched.get(timeframe)!);
    }
    if (mode === "fetch") return;

    for (const timeframe of TIMEFRAMES) {
      const { bars, windowStartIndex } = await loadBarsForRun(
        client,
        instrument.symbol,
        timeframe,
        lookbackStart(timeframe, now),
        now,
        config.engine.warmupBars,
      );
      const stored = await loadLevelsForUpdate(client, instrument.symbol, timeframe);
      const changes = computeLevels({
        symbol: instrument.symbol,
        timeframe,
        priceSource: config.priceSource,
        bars,
        windowStartIndex,
        stored,
        params: config.engine,
      });
      await applyLevelChanges(client, changes);
    }
  });
}
