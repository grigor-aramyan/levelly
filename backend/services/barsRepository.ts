import type { Queryable } from "../db/pool";
import type { Bar, Timeframe } from "../domain/types";

interface BarRow {
  start_time: Date;
  end_time: Date;
  open: number;
  high: number;
  low: number;
  close: number;
}

const toBar = (row: BarRow): Bar => ({
  startTime: row.start_time,
  endTime: row.end_time,
  open: row.open,
  high: row.high,
  low: row.low,
  close: row.close,
});

export async function getLastBarEnd(db: Queryable, symbol: string, timeframe: Timeframe): Promise<Date | null> {
  const { rows } = await db.query<{ end_time: Date | null }>(
    "SELECT max(end_time) AS end_time FROM price_bars WHERE symbol = $1 AND timeframe = $2",
    [symbol, timeframe],
  );
  return rows[0]?.end_time ?? null;
}

const UPSERT_CHUNK = 1000; // 8 parameters per bar, well under Postgres' 65535 limit

export async function upsertBars(db: Queryable, symbol: string, timeframe: Timeframe, bars: readonly Bar[]): Promise<void> {
  for (let i = 0; i < bars.length; i += UPSERT_CHUNK) {
    await upsertChunk(db, symbol, timeframe, bars.slice(i, i + UPSERT_CHUNK));
  }
}

async function upsertChunk(db: Queryable, symbol: string, timeframe: Timeframe, bars: readonly Bar[]): Promise<void> {
  const values: unknown[] = [];
  const tuples = bars.map((bar, i) => {
    values.push(symbol, timeframe, bar.startTime, bar.endTime, bar.open, bar.high, bar.low, bar.close);
    const p = i * 8;
    return `($${p + 1}, $${p + 2}, $${p + 3}, $${p + 4}, $${p + 5}, $${p + 6}, $${p + 7}, $${p + 8})`;
  });
  await db.query(
    `INSERT INTO price_bars (symbol, timeframe, start_time, end_time, open, high, low, close)
     VALUES ${tuples.join(", ")}
     ON CONFLICT (symbol, timeframe, start_time) DO UPDATE SET
       end_time = EXCLUDED.end_time, open = EXCLUDED.open, high = EXCLUDED.high,
       low = EXCLUDED.low, close = EXCLUDED.close, updated_at = now()`,
    values,
  );
}

/**
 * Loads `warmupBars` bars before `windowStart`, then every bar from `windowStart` that closed by
 * `until`, ascending. Returns the bars and the index of the first window bar.
 */
export async function loadBarsForRun(
  db: Queryable,
  symbol: string,
  timeframe: Timeframe,
  windowStart: Date,
  until: Date,
  warmupBars: number,
): Promise<{ bars: Bar[]; windowStartIndex: number }> {
  const warmup = await db.query<BarRow>(
    `SELECT start_time, end_time, open, high, low, close FROM price_bars
     WHERE symbol = $1 AND timeframe = $2 AND start_time < $3
     ORDER BY start_time DESC LIMIT $4`,
    [symbol, timeframe, windowStart, warmupBars],
  );
  const window = await db.query<BarRow>(
    `SELECT start_time, end_time, open, high, low, close FROM price_bars
     WHERE symbol = $1 AND timeframe = $2 AND start_time >= $3 AND end_time <= $4
     ORDER BY start_time ASC`,
    [symbol, timeframe, windowStart, until],
  );
  const warmupBarsAsc = warmup.rows.reverse().map(toBar);
  return { bars: [...warmupBarsAsc, ...window.rows.map(toBar)], windowStartIndex: warmupBarsAsc.length };
}
