# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Levelly is an agent and tools for automatically identifying trading levels (support/resistance lines) from OHLC data. The repo is at the scaffolding stage: an Express 5 server with a placeholder endpoint. The engine itself is not implemented yet.

**The authoritative spec is `docs/Trading Levels Engine — Rule Spec v1.md`.** Read it before working on any detection, merging, storage or output logic. It defines exact rules, parameters, statuses and output fields, and lists open points and to-dos that are still undecided.

## Commands

- `npm run build`: compile TypeScript (`tsc -p backend`) into `dist/backend/`
- `npm start`: build, then run `dist/backend/index.js` (port from `PORT`, default 3000)
- No test runner or linter is configured yet (`npm test` is a stub that exits 1).

## Architecture

- `backend/` is the TypeScript root with its own `tsconfig.json` (strict, `module: nodenext`, CommonJS output, source maps). The build output goes to `dist/backend/`, which mirrors `backend/`.
- Layering: `backend/index.ts` creates the app and mounts `apiRouter` at `/api`. `backend/api/` holds Express routers (one file per resource, registered in `api/index.ts`), and these call plain functions in `backend/services/`. Keep business logic in services, not routers.
- `node-pg-migrate` is a dependency (Postgres is the planned store for confirmed levels). `backend/migrations/` is excluded from the TS build in `tsconfig.json`, so migrations go there.

## Engine conventions to respect (from the spec)

These are easy to get wrong and affect every piece of engine code:

- Prices are stored and compared as **integers in points** (1.08437 → 108437), never as floats.
- All time is **UTC**. The trading window is 07:00–19:00 UTC. Out-of-window bars feed ATR only; all level logic uses in-window bars, joined across days.
- Thresholds are multiples of the **ATR at the level's pivot bar** (ATR 14, SMA of true range), and `threshold × ATR` is rounded **up** to whole points. Meeting a threshold exactly counts as meeting it.
- A close exactly at a level counts as neither side and is skipped in consecutive-close counts. Ties between equal wicks go to the later bar.
- Tunable parameters (`T1_REJECTION_ATR`, `MERGE_ATR`, `RETEST_WINDOW_BARS`, etc.) belong in config, not hard-coded.
- Do not assume fixed bar counts per lookback, because half-days vary them.

## Out of scope

- Tests