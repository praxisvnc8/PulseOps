export type TimeRangeKey = '1h' | '24h' | '7d';

const RANGE_MS: Record<TimeRangeKey, number> = {
  '1h': 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
};

export function resolveTimeRange(range: TimeRangeKey, now: Date = new Date()): {
  range: TimeRangeKey;
  since: Date;
  until: Date;
  durationMs: number;
} {
  const durationMs = RANGE_MS[range];
  return {
    range,
    since: new Date(now.getTime() - durationMs),
    until: now,
    durationMs,
  };
}

export function roundToTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}
