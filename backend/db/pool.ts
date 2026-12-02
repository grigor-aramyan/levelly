import { Pool, type PoolClient } from "pg";
import { config } from "../config";

/** The single connection pool for the whole process, created when this module is first imported. */
export const pool = new Pool({ connectionString: config.databaseUrl });

pool.on("error", (error) => {
  console.error("Unexpected error on idle Postgres client:", error);
});

/** Something that can run queries: the pool itself or a client inside a transaction. */
export type Queryable = Pick<PoolClient, "query">;

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Runs `fn` while holding a session-level advisory lock. Returns false without running `fn` if
 * another run holds the lock.
 */
export async function withAdvisoryLock(key: number, fn: () => Promise<void>): Promise<boolean> {
  const client = await pool.connect();
  try {
    const { rows } = await client.query<{ locked: boolean }>("SELECT pg_try_advisory_lock($1) AS locked", [key]);
    if (!rows[0]?.locked) return false;
    try {
      await fn();
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [key]);
    }
    return true;
  } finally {
    client.release();
  }
}
