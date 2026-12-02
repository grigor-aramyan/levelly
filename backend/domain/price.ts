/**
 * Converts a decimal price string ("1.08437") to integer points (108437) without float math.
 * Extra decimals beyond `decimals` are rounded half up.
 */
export function parsePricePoints(raw: string, decimals: number): number {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(raw.trim());
  if (!match) throw new Error(`Invalid price "${raw}"`);

  const integerPart = match[1]!;
  const fraction = (match[2] ?? "").padEnd(decimals + 1, "0");
  let points = Number(integerPart) * 10 ** decimals + Number(fraction.slice(0, decimals) || "0");
  if (Number(fraction[decimals]) >= 5) points += 1;

  if (!Number.isSafeInteger(points)) throw new Error(`Price "${raw}" is out of range`);
  return points;
}

/** `ceil(multiple × atr)` in whole points. Meeting the result exactly counts as meeting the threshold. */
export function atrThreshold(multiple: number, atr: number): number {
  // toFixed strips float noise such as 0.1 × 30 = 3.0000000000000004 before the ceil.
  return Math.ceil(Number((multiple * atr).toFixed(6)));
}
