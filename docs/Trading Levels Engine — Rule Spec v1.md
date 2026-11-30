# Trading Levels Engine — Rule Spec v1

Nov 27, 2026 · @grig

## Global conventions

The engine detects two level types (rejection and mirror) on 15m, 1h and 4h bars from OHLC data, using closed bars only, and outputs exact price lines tagged by timeframe.

- **Stack:** TypeScript on Node.js.
- **Instruments:** any OHLC instrument; EUR/USD is the reference case.
- **Timeframes:** 15m, 1h, 4h. No detection on 5m.
- **Price source:** one source for the whole project, fixed and never switched. Mid if available, otherwise bid (bid is the likely choice). Document the choice.
- **Price storage:** integers in points (1.08437 → 108437). All comparisons are done on integers.
- **Time:** everything in UTC. Broker time zones are ignored; 1h and 4h bars are aligned to UTC.
- **Trading window:** 07:00–19:00 UTC each trading day. The 4h bars inside the window are 07–11, 11–15 and 15–19.
- **In-window vs out-of-window bars:** out-of-window bars feed ATR only. Pivots, breakout closes, retest wicks and all other level logic use in-window bars only. In-window bars are joined across days (day N 19:00 is followed by day N+1 07:00), so sequences can span the overnight gap.
- **Trading days:** weekends and holidays are excluded; half-days count as trading days. Bar counts per lookback vary slightly because of half-days, so nothing may assume exactly 144 bars.
- **ATR:** period 14, simple moving average of true range, on the level's own timeframe, computed over all bars (in and out of window).
- **ATR reference:** every threshold for a level uses the ATR at the time of that level's pivot bar.
- **Threshold rounding:** threshold × ATR is rounded up (ceil) to whole points. Equal to a threshold counts as meeting it.
- **Close exactly at a level:** counts as neither above nor below. In consecutive-close counts it is skipped and the run continues.
- **Ties:** when two bars have equal wick extremes, the later bar wins.

## Parameters

All thresholds are multiples of pivot-time ATR unless marked as bars. These are the starting values for tuning; store them in config, not in code.

| Key | Applies to | Start value | Meaning |
| --- | --- | --- | --- |
| `T1_REJECTION_ATR` | Type 1 | 5 | Minimum wick reversal away from a pivot to confirm a rejection level |
| `T2_REJECTION_ATR` | Type 2 | 3 | Minimum wick reversal away from a pivot to make it a mirror candidate |
| `MERGE_ATR` | Merging | 2 | Max distance between two confirmed same-timeframe levels to merge (uses the larger of the two ATRs) |
| `BREAK_CLOSES` | Breakout | 2 bars | Consecutive closes beyond the level |
| `BREAK_EXTENSION_ATR` | Breakout | 1 | At least one of the first 2 breakout closes must be this far beyond the level |
| `RETEST_ZONE_ATR` | Type 2 | 1 | Retest zone width on the breakout side of the level |
| `RETEST_WINDOW_BARS` | Type 2 | 7 bars | Bars allowed for the first retest, counted after the first close beyond the extension |
| `CONFIRM_WINDOW_BARS` | Type 2 | 5 bars | Bars allowed for confirmation, the retest bar is bar 1 |
| `INVALIDATE_PENETRATION_ATR` | Type 2 | 1.5 | One close this far beyond the level against the breakout invalidates (retest phase only) |
| `INVALIDATE_CLOSES` | Type 2 | 5 bars | Consecutive closes on the wrong side invalidate (retest phase only) |
| `ATR_PERIOD` | ATR | 14 bars | SMA of true range |
| `WARMUP_BARS` | Data | ATR\_PERIOD + 10 | Extra bars fetched before the lookback window |
| `LOOKBACK_15M` | Window | 3 trading days | About 144 in-window bars |
| `LOOKBACK_1H` | Window | 12 trading days | About 144 in-window bars |
| `LOOKBACK_4H` | Window | 48 trading days | About 144 in-window bars |
| `WINDOW_UTC` | Window | 07:00–19:00 | Daily trading window |

Note: with the confirmation window at 5 bars, `INVALIDATE_CLOSES` = 5 can never fire before the candidate times out. In practice only `INVALIDATE_PENETRATION_ATR` decides invalidation at these values.

## Type 1: rejection levels

A rejection level is a pivot wick from which price later moved at least `T1_REJECTION_ATR` (5 × pivot-time ATR) the other way. The line is the pivot's wick extreme.

**Direction label** (required field):

- `rejection_down`: a high pivot. Price was rejected downward; the line is the bar's high. Acts as resistance.
- `rejection_up`: a low pivot. Price was rejected upward; the line is the bar's low. Acts as support.

**Pivot definition:**

1. A high pivot is the bar with the highest high since the previous confirmed low pivot of the same threshold set. A low pivot is the mirror case. If there is no previous opposite pivot in the window, count from the window start.
2. Pivots do not have to alternate. Several same-direction pivots may occur if each meets the rules.
3. Ties go to the later bar.
4. Pivots inside the warm-up period never count.

**Confirmation:**

1. A high pivot is confirmed when a later in-window bar's low reaches pivot high − 5 × ATR (wick-based), before any bar's high exceeds the pivot high.
2. If a bar's high exceeds the candidate first, that bar becomes the new candidate (wicks replace pivots).
3. A low pivot is the mirror case.
4. Until confirmed, the candidate is tracked internally as pending. It can repaint and is not output.

**Statuses in output:** `confirmed`, `broken`.

**Break:**

1. A confirmed type-1 level is broken by the breakout rule in the Type 2 section: 2 consecutive closes beyond the level, at least one of the first 2 closing beyond 1 × ATR.
2. A broken level is tagged `broken`, stays in output and is handed to the type-2 detector as a candidate for that breakout direction.
3. If that candidate confirms, the level is tagged both type 1 and type 2.
4. If the candidate dies, the level stays `broken` permanently. It cannot become a type-2 candidate again for the same breakout direction.

**Lifetime:** confirmed levels are stored and persist after their pivot leaves the lookback window. For now they are removed only by merging; separate invalidation and clean-up rules come later.

## Type 2: mirror levels

A mirror level is a rejection pivot that price broke, retested from the other side, and left again in the breakout direction. The line is always the original pivot's wick extreme.

&#91;embedded content: type-2 state flow · 4 stages, 2 exits\]

Every stage has a bar limit; missing it removes the candidate from output.

**Candidates:**

1. Any confirmed swing whose wick reversal is at least `T2_REJECTION_ATR` (3 × pivot-time ATR). It uses the type-1 pivot definition with the 3 ATR threshold.
2. Any broken type-1 level. Every type-1 level can become type 2; not every type-2 level is type 1.
3. Direction-bound: a high pivot can only break upward and becomes support. A low pivot can only break downward and becomes resistance.
4. Candidates never merge; only confirmed levels do.

**1. Breakout** → status `broken_waiting_retest`

1. Two consecutive closes beyond the level. Closes exactly at the level are skipped.
2. At least one of the first 2 closes must be beyond level ± 1 × ATR (`BREAK_EXTENSION_ATR`), in the breakout direction.

**2. Retest** → status `retesting`

1. The retest zone runs from the level to 1 × ATR beyond it on the breakout side (`RETEST_ZONE_ATR`).
2. A retest is a bar whose wick enters the zone. Closing inside is not required.
3. Only bars after the first close beyond 1 × ATR can retest. If breakout bar 1 closed beyond 1 × ATR, bar 2's wick can be the retest.
4. The retest must happen within `RETEST_WINDOW_BARS` (7). Count starts at the first bar after the first close beyond 1 × ATR.
5. Only the first retest counts. No retest in time means the candidate dies.
6. Wicks through the level to the wrong side are allowed.

**3. Confirmation** → status `confirmed`

1. A close beyond the zone (level ± 1 × ATR) in the breakout direction, within `CONFIRM_WINDOW_BARS` (5). The retest bar is bar 1.
2. The same bar can retest (wick into the zone) and confirm (close beyond it).

**Invalidation** (retest phase only)

1. One close beyond level ∓ 1.5 × ATR on the opposite side of the breakout (`INVALIDATE_PENETRATION_ATR`), or 5 consecutive closes on the opposite side (`INVALIDATE_CLOSES`).
2. An invalidated candidate is removed from output.
3. Neither confirmation nor invalidation within the confirmation window: the candidate dies and is removed from output.

**After confirmation:**

1. Later retests are fine. For now no further invalidation applies; the level persists until merged.
2. If the level started as type 1, it is tagged both types.

**Opposite-direction candidates:**

1. If price breaks the same level in the opposite direction under the breakout rule, a new opposite-direction candidate is created.
2. It must meet every rule on its own, including its own ≥ 3 × ATR rejection from the new side.
3. It is tracked in parallel with the original until the original is invalidated or dies.

## Merging

Only confirmed levels on the same timeframe merge. They merge when within `MERGE_ATR` (2 × the larger of the two levels' pivot-time ATRs). Levels on different timeframes are never merged; all are output for consumers to filter.

**Order of operations:**

1. Merge type-1 levels with each other.
2. Merge type-2 levels with each other.
3. Apply the mixed rule between the winning type-1 and winning type-2 level.

A level tagged both type 1 and type 2 joins the type-1 group and follows type-1 rules.

**Type 1 vs type 1:** the most extreme wins, decided by the newest pivot's direction (by confirmation time). If the newest is a high pivot, the highest price wins. If it's a low pivot, the lowest price wins. High and low pivots merge with each other.

**Type 2 vs type 2:** the most recently confirmed wins. Support or resistance role is ignored.

**Mixed (type 1 vs type 2):**

- Type 1 is `rejection_up`: keep type 2 if it is lower, otherwise keep type 1.
- Type 1 is `rejection_down`: keep type 2 if it is higher, otherwise keep type 1.
- Type-2 levels have no up/down label; only prices are compared.

**Losers:** the losing level is dropped with all its tags. The winner inherits nothing.

**Chains:**

1. Clusters are processed oldest first, by confirmation time.
2. Example: A is within 2 × ATR of B, B is within 2 × ATR of C, but A is not within 2 × ATR of C. First merge A and B. If the winner is within 2 × ATR of C, merge it with C. Otherwise both remain.

## Run cycle

A full recompute runs at each in-window 4h bar close: 11:00, 15:00 and 19:00 UTC on trading days. Between runs, 15m and 1h levels can be up to 4 hours stale; consumers should know this.

**Each run, per instrument and timeframe:**

1. Fetch the lookback window of closed bars, plus `WARMUP_BARS` before it, plus all out-of-window bars in that span for ATR.
2. Compute true range and ATR(14, SMA) over all bars.
3. Detect type-1 and type-2 pivots on in-window bars, excluding the warm-up period.
4. Run confirmation, breakout, retest and invalidation state logic for all fresh levels and candidates.
5. Load stored confirmed levels from persistent storage.
6. Run the merge process over fresh and stored confirmed levels together.
7. Write the surviving confirmed levels back to storage; delete merge losers.
8. Publish output: surviving levels plus live type-2 candidates.

## Output

Each run outputs a flat list of current levels per instrument, with no history and no stable IDs. The target is about 2–5 levels per timeframe per run.

| Field | Type | Values / notes |
| --- | --- | --- |
| `symbol` | string | e.g. `EURUSD` |
| `timeframe` | enum | `15m`, `1h`, `4h` |
| `price` | integer | Points; the pivot's wick extreme |
| `types` | array | `["type1"]`, `["type2"]` or both |
| `direction` | enum | `rejection_up` or `rejection_down`; type-1 levels only |
| `status` | enum | Type 1: `confirmed`, `broken`. Type 2: `broken_waiting_retest`, `retesting`, `confirmed` |
| `pivotTime` | UTC timestamp | Bar that formed the pivot |
| `confirmedTime` | UTC timestamp | When the level reached `confirmed`; used for recency in merging |
| `atrAtPivot` | integer | Points; stored so thresholds and merges stay reproducible |
| `priceSource` | enum | `bid` or `mid`, fixed per project |

Not output: type-1 pending pivots, invalidated or dead type-2 candidates, merge losers.

## Implementation to-dos

- [ ] Pick a forex holiday calendar source (mainly Christmas and New Year) so holidays are excluded from trading-day counts
- [ ] Pick the data provider and confirm bid vs mid; document it
- [ ] Build 1h and 4h bars from 15m data, aligned to UTC, so 4h bars land on 07–11, 11–15, 15–19 in window
- [ ] Design the persistent storage schema for confirmed levels (and candidate state, see open points)
- [ ] Define the evaluation metric before tuning: reaction rate at levels vs randomly placed lines, walk-forward
- [ ] Later: invalidation and clean-up rules for stored levels of both types, and a `broken` state for confirmed type 2

## Decisions (Nov 30, 2026)

Resolved after review of this spec and `specs/1_level_identification_logic_and_cron.md`. **Where these conflict with earlier sections, these win.**

### Data and scheduling

- **Provider:** Twelve Data, **bid** prices, returned as strings and parsed to integer points without floats. Scale is 5 decimals, shared by all instruments (EUR/USD, GBP/USD). Instruments are fixed in code for now.
- **Bars:** every timeframe (15m, 1h, 4h) is fetched separately from Twelve Data with explicit `start_time`/`end_time`, in one request per instrument and timeframe. Results are filtered locally: only closed, in-window (07:00–19:00 UTC) bars on trading days are stored. No 4h or 1h aggregation from smaller bars.
- **Out-of-window bars are not stored and do not feed ATR** (overrides "ATR computed over all bars"). ATR uses in-window bars only. At a day gap, true range uses the previous stored bar's close: `max(high, prevClose) − min(low, prevClose)`.
- **Weekends and holidays** are dropped everywhere, ATR included. Crons do nothing on weekends (and holidays, once a calendar is chosen).
- **Lookback:** counted in trading days, and the current partial day counts as one of them.
- **Warm-up:** `WARMUP_BARS` = `ATR_PERIOD + 10` = 24 in-window bars, counted separately, before the first lookback bar.
- **Fetch:** always from the last stored bar to now. If nothing is stored, fetch the full lookback plus warm-up.
- **Schedule:** 07:05 (fetch only), 11:05, 15:05, 19:05 UTC (fetch and compute). Unclosed bars are dropped.
- **Failures:** errors go to a `logs` table (tag `error`, message, code, raw details). A Postgres advisory lock prevents overlapping runs.
- **Transactions:** one transaction per run per instrument, covering all timeframes.
- **Bar pruning:** none for now.

### Detection and state

- **ATR at pivot** includes the pivot bar's own true range. `atrAtPivot` is rounded to whole points, and thresholds are `ceil(k × atrAtPivot)`.
- **All boundaries are inclusive:** extension, retest zone, confirmation, invalidation and merge distance.
- **State model:** confirmed levels are immutable once stored. Pending pivots and type-2 candidates are **not stored**. Each run replays the stored bars of the lookback window to rebuild them. Fresh levels are matched to stored ones by (symbol, timeframe, pivotTime, price) and are not written twice. Break checks and type-2 candidates for stored levels whose pivot left the window are replayed over the window bars too. Small differences between runs, such as new levels with older pivot times as the window slides, are accepted.
- **Pivot search:** "since the previous confirmed low pivot" counts from the low pivot's **bar**, not its confirmation bar.
- **Same-bar conflict:** if a bar meets the confirmation threshold, the candidate is confirmed and that bar's higher high (or lower low) is ignored.
- **Equal extremes:** an equal high (or low) does not replace the candidate. Only a strictly higher high (lower low) replaces it.
- **Two detectors run in parallel** (5 ATR and 3 ATR) with no de-duplication. A broken type-1 level hands off its own type-2 candidate, and a 3-ATR swing at the same pivot is tracked separately.
- **Breakout:** the run of closes does not slide. If neither of the first 2 closes beyond the level reaches the 1 × ATR extension, the breakout fails and **the level is void for that direction**:
  - a type-2 candidate dies and can never be a candidate again in that direction;
  - a type-1 level stays `confirmed` and in output, but can never be broken or become a type-2 candidate in that direction.
- **Retest** can only happen after the breakout is complete (after the 2nd close).
- **Invalidation** applies in both `broken_waiting_retest` and `retesting`. Penetration (1.5 × ATR) applies in both. The consecutive-close count starts only after the retest.
- **Dead candidates** of any origin can never be candidates again in the same direction.
- **Opposite-direction candidate:** measured from the original pivot price, using the original pivot's ATR. Its `pivotTime` is the close time of the first bar that closes at or beyond 3 × ATR from the original price in the opposite direction. It is dropped if the original confirms. It continues if the original dies or is invalidated.
- **Candidates are never output.** The API returns only stored levels, with type-1 statuses `confirmed`/`broken` and type-2 status `confirmed`. Unbroken 3-ATR swings are never output.
- **Timestamps:** `pivotTime` and `confirmedTime` are bar **close** times.

### Merging

- Merges apply to every level that was ever confirmed, including `broken` type-1 levels.
- When a broken type-1 level's type-2 candidate confirms, it becomes a separate type-2 level. That level then merges with its parent type-1 level under the mixed rule.
- **Every mixed merge creates a new dual-tagged row** (`types: ["type1","type2"]`, status `confirmed`). Price, pivotTime, atrAtPivot and direction come from the winner. `confirmedTime` is the close time of the last bar processed in the run. Both source rows are deleted. This replaces "losers are dropped with all their tags" for mixed merges.
- There is no cluster entity. Within each step (type 1 vs type 1, type 2 vs type 2, mixed), the **closest pair within `MERGE_ATR` merges first**. Merging repeats until no pair is within range. The mixed rule also uses `MERGE_ATR`.
- Merge losers are not tombstoned. If re-detected, they merge again.
- Type-2 levels have no role or direction field.
- Levels are not cleaned up in v1. They may pile up past the 2–5 target.

## Open points

All five are resolved by the Decisions section above: 1 is accepted (identity is symbol, timeframe, pivotTime, price), 2 and 3 are handled by replaying window bars each run instead of storing candidate state, 4 is noted, and 5 is dropped.

These came out of writing the spec. Each has a proposed default you can accept or change.

1. **Re-detected pivots.** Every run re-detects pivots still in the window that are already stored. Without de-duplication they would merge with their own stored copy. Proposed: treat (timeframe, pivotTime, price) as identity and de-duplicate before merging.
2. **Stored levels and new bars.** A stored confirmed type-1 level whose pivot left the window can still be broken. Proposed: run break detection against stored levels on each run's new bars.
3. **Candidate state across runs.** A type-2 candidate from a stored level can't be rebuilt from window bars once its pivot aged out. Proposed: store live candidate state (stage, bar counts) as well as confirmed levels.
4. **Pivot definition in practice.** With "highest high since the previous opposite pivot", a second high pivot must exceed the first. Reaching it needs a large rally, which usually confirms a low pivot in between. So pivots will mostly alternate in practice even though alternation isn't required. No change needed; noted for when you inspect results.
5. **Superseded rule.** The earlier rule "unconfirmed levels spanning the overnight gap are removed" no longer applies now that in-window bars are joined across days. Proposed: drop it.
