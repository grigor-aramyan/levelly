import { Cron } from "croner";
import { logError } from "../services/logs";
import { runCycle, type RunMode } from "../services/runCycle";

/**
 * Runs start 5 minutes past each mark so the bars closing on the hour are final:
 * 07:05 fetch only; 11:05, 15:05, 19:05 fetch and compute (one per in-window 4h close).
 * Weekdays only; runCycle also skips holidays.
 */
const SCHEDULE: readonly { pattern: string; mode: RunMode }[] = [
  { pattern: "5 7 * * 1-5", mode: "fetch" },
  { pattern: "5 11,15,19 * * 1-5", mode: "compute" },
];

export function startScheduler(): Cron[] {
  return SCHEDULE.map(
    ({ pattern, mode }) =>
      new Cron(pattern, { timezone: "UTC", protect: true, name: `levels-${mode}` }, async () => {
        try {
          await runCycle(mode);
        } catch (error) {
          await logError(`Scheduled ${mode} run crashed`, error);
        }
      }),
  );
}
