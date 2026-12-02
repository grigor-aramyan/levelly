export interface Instrument {
  /** Symbol used in storage and output, e.g. `EURUSD`. */
  readonly symbol: string;
  /** Symbol used by Twelve Data, e.g. `EUR/USD`. */
  readonly providerSymbol: string;
}

/** Fixed for now; will become dynamic later. */
export const INSTRUMENTS: readonly Instrument[] = [
  { symbol: "EURUSD", providerSymbol: "EUR/USD" },
  { symbol: "GBPUSD", providerSymbol: "GBP/USD" },
];
