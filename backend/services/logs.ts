import { pool } from "../db/pool";

export type LogTag = "error" | "warning";

/** Writes a row to the `logs` table. Never throws: falls back to the console if the insert fails. */
export async function writeLog(tag: LogTag, message: string, code?: string | number | null, details?: string): Promise<void> {
  try {
    await pool.query("INSERT INTO logs (tag, message, code, details) VALUES ($1, $2, $3, $4)", [
      tag,
      message,
      code === undefined || code === null ? null : String(code),
      details ?? null,
    ]);
  } catch (logError) {
    console.error(`Failed to write ${tag} log "${message}":`, logError);
  }
}

export async function logError(context: string, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  const code = typeof error === "object" && error !== null && "code" in error ? (error.code as string | number) : null;
  const details = error instanceof Error ? (error.stack ?? message) : JSON.stringify(error);
  console.error(`${context}:`, error);
  await writeLog("error", `${context}: ${message}`, code, details);
}
