import type { ColumnDefinitions, MigrationBuilder } from 'node-pg-migrate';

export const shorthands: ColumnDefinitions | undefined = undefined;

export async function up(pgm: MigrationBuilder): Promise<void> {
  pgm.createType('timeframe', ['15m', '1h', '4h']);
  pgm.createType('pivot_side', ['high', 'low']);
  pgm.createType('level_status', ['confirmed', 'broken']);
  pgm.createType('price_source', ['bid', 'mid']);

  // Closed, in-window bars on trading days only. Prices are integer points.
  pgm.createTable('price_bars', {
    id: 'bigserial primary key',
    symbol: { type: 'text', notNull: true },
    timeframe: { type: 'timeframe', notNull: true },
    start_time: { type: 'timestamptz', notNull: true },
    end_time: { type: 'timestamptz', notNull: true },
    open: { type: 'integer', notNull: true },
    high: { type: 'integer', notNull: true },
    low: { type: 'integer', notNull: true },
    close: { type: 'integer', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('price_bars', 'price_bars_symbol_timeframe_start_key', {
    unique: ['symbol', 'timeframe', 'start_time'],
  });
  pgm.addConstraint('price_bars', 'price_bars_time_order_check', {
    check: 'end_time > start_time',
  });
  pgm.addConstraint('price_bars', 'price_bars_ohlc_check', {
    check: 'low <= high AND low <= open AND low <= close AND high >= open AND high >= close',
  });

  // Confirmed levels only (type-2 candidates are never stored).
  pgm.createTable('levels', {
    id: 'bigserial primary key',
    symbol: { type: 'text', notNull: true },
    timeframe: { type: 'timeframe', notNull: true },
    price: { type: 'integer', notNull: true },
    is_type1: { type: 'boolean', notNull: true },
    is_type2: { type: 'boolean', notNull: true },
    // high pivot -> rejection_down, low pivot -> rejection_up (direction is only output for type 1)
    pivot_side: { type: 'pivot_side', notNull: true },
    status: { type: 'level_status', notNull: true },
    // a type-1 level whose breakout failed: it can never be broken or become a type-2 candidate
    breakout_void: { type: 'boolean', notNull: true, default: false },
    pivot_time: { type: 'timestamptz', notNull: true },
    confirmed_time: { type: 'timestamptz', notNull: true },
    atr_at_pivot: { type: 'integer', notNull: true },
    price_source: { type: 'price_source', notNull: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.addConstraint('levels', 'levels_has_type_check', { check: 'is_type1 OR is_type2' });
  pgm.addConstraint('levels', 'levels_broken_is_type1_only_check', {
    check: "status = 'confirmed' OR (is_type1 AND NOT is_type2)",
  });
  pgm.addConstraint('levels', 'levels_atr_positive_check', { check: 'atr_at_pivot > 0' });
  pgm.createIndex('levels', ['symbol', 'timeframe']);

  pgm.createTable('logs', {
    id: 'bigserial primary key',
    tag: { type: 'text', notNull: true },
    message: { type: 'text', notNull: true },
    code: { type: 'text' },
    details: { type: 'text' },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('logs', ['tag', 'created_at']);
}

export async function down(pgm: MigrationBuilder): Promise<void> {
  pgm.dropTable('logs');
  pgm.dropTable('levels');
  pgm.dropTable('price_bars');
  pgm.dropType('price_source');
  pgm.dropType('level_status');
  pgm.dropType('pivot_side');
  pgm.dropType('timeframe');
}
