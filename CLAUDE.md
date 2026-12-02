# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Levelly is an agent and tools for automatically identifying trading levels (support/resistance lines) from OHLC data. An Express 5 server exposes stored levels; scheduled jobs fetch bars from Twelve Data and run the engine.

**The authoritative spec is `docs/Trading Levels Engine — Rule Spec v1.md`.** Read it before working on any detection, merging, storage or output logic. It defines exact rules, parameters, statuses and output fields. Its **Decisions** section overrides earlier sections where they conflict. `specs/1_level_identification_logic_and_cron.md` describes the data feed, schedule and architecture.

## Commands

- `npm run build`: compile TypeScript (`tsc -p backend`) into `dist/backend/`
- `npm start`: build, then run `dist/backend/index.js` (port from `PORT`, default 3000). Starts the scheduler too.
- `npm run migrate -- up -m backend/migrations`: apply migrations (reads `DATABASE_URL`, from `.env` if present). `down` reverts the last one.
- `npm run migrate -- create <name> -j ts -m backend/migrations`: create a new TypeScript migration. Always create migrations with this command.
- Copy `.env.example` to `.env`. Every engine parameter is required and validated at startup in `backend/config.ts`.
- No test runner or linter is configured yet (`npm test` is a stub that exits 1).

## Architecture

- `backend/` is the TypeScript root with its own `tsconfig.json` (strict, `module: nodenext`, CommonJS output, source maps). The build output goes to `dist/backend/`, which mirrors `backend/`.
- Layering: `backend/index.ts` creates the app and mounts `apiRouter` at `/api`. `backend/api/` holds Express routers (one file per resource, registered in `api/index.ts`), and these call plain functions in `backend/services/`. Keep business logic in services, not routers.
- `backend/migrations/` holds `node-pg-migrate` migrations, loaded by its CLI and excluded from the TS build.
- `backend/config.ts` loads `.env` and exports a frozen `config`. Import it, never read `process.env` elsewhere.
- `backend/db/pool.ts` is the single `pg.Pool`, with `withTransaction` and `withAdvisoryLock` helpers.
- `backend/domain/`: types, the immutable `Level` entity and its allowed transitions (`markBroken`, `voidBreakout`), the trading calendar and price parsing.
- `backend/services/engine/` is pure (no I/O): `atr`, `pivots` (swing detection for one threshold), `candidate` (type-2 breakout/retest/confirm state machine), `merge`, and `compute`, which runs one symbol and timeframe and returns inserts, updates and deletes.
- `backend/services/runCycle.ts` runs a job: fetch bars (`ingest.ts`, `twelveData.ts`), then per instrument one transaction that stores bars and, in compute runs, applies level changes. `backend/jobs/scheduler.ts` schedules runs at 07:05 (fetch only) and 11:05/15:05/19:05 UTC (fetch and compute) on weekdays.
- The API (`GET /api/levels`) only reads stored levels. Candidates are never stored; each run replays the window bars.

## Engine conventions to respect (from the spec)

These are easy to get wrong and affect every piece of engine code:

- Prices are stored and compared as **integers in points** (1.08437 → 108437), never as floats.
- All time is **UTC**. The trading window is 07:00–19:00 UTC. Only in-window bars on trading days are stored or used, ATR included, and they are joined across days.
- Thresholds are multiples of the **ATR at the level's pivot bar** (ATR 14, SMA of true range), and `threshold × ATR` is rounded **up** to whole points. Meeting a threshold exactly counts as meeting it.
- A close exactly at a level counts as neither side and is skipped in consecutive-close counts. An equal wick never replaces a pivot candidate; only a strictly more extreme one does.
- Tunable parameters (`T1_REJECTION_ATR`, `MERGE_ATR`, `RETEST_WINDOW_BARS`, etc.) belong in config, not hard-coded.
- Do not assume fixed bar counts per lookback, because half-days vary them.

## Out of scope

- Tests