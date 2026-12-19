import { describe, expect, it } from 'vitest';
import {
  createMonitorSchema,
  updateMonitorSchema,
} from '../../src/validators/monitorValidators';

describe('monitorValidators', () => {
  it('applies sensible defaults for valid monitor creation', () => {
    const result = createMonitorSchema.safeParse({
      name: 'Example API',
      url: 'https://api.example.com/health',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.method).toBe('GET');
      expect(result.data.intervalSeconds).toBe(60);
      expect(result.data.timeoutMs).toBe(10000);
      expect(result.data.expectedStatusMin).toBe(200);
      expect(result.data.expectedStatusMax).toBe(299);
      expect(result.data.enabled).toBe(true);
    }
  });

  it('rejects missing name, invalid URL, unsupported method, and embedded credentials', () => {
    expect(
      createMonitorSchema.safeParse({ name: '   ', url: 'https://api.example.com' }).success,
    ).toBe(false);

    expect(
      createMonitorSchema.safeParse({ name: 'Bad Scheme', url: 'ftp://api.example.com' }).success,
    ).toBe(false);

    expect(
      createMonitorSchema.safeParse({
        name: 'Creds',
        url: 'https://admin:secret@api.example.com',
      }).success,
    ).toBe(false);

    expect(
      createMonitorSchema.safeParse({
        name: 'Bad Method',
        url: 'https://api.example.com',
        method: 'POST',
      }).success,
    ).toBe(false);
  });

  it('rejects timeout >= interval and invalid status ranges', () => {
    expect(
      createMonitorSchema.safeParse({
        name: 'Bad Timeout',
        url: 'https://api.example.com',
        intervalSeconds: 15,
        timeoutMs: 15000,
      }).success,
    ).toBe(false);

    expect(
      createMonitorSchema.safeParse({
        name: 'Bad Range',
        url: 'https://api.example.com',
        expectedStatusMin: 300,
        expectedStatusMax: 200,
      }).success,
    ).toBe(false);
  });

  it('rejects empty update payloads and unknown keys', () => {
    expect(updateMonitorSchema.safeParse({}).success).toBe(false);
    expect(updateMonitorSchema.safeParse({ confirmReset: true }).success).toBe(false);
    expect(updateMonitorSchema.safeParse({ name: 'Renamed' }).success).toBe(true);
    expect(updateMonitorSchema.safeParse({ name: 'Renamed', nmae: 'Typo' }).success).toBe(false);
    expect(
      createMonitorSchema.safeParse({
        name: 'Typo Check',
        url: 'https://api.example.com',
        intervlSeconds: 30,
      }).success,
    ).toBe(false);
  });

  it('enforces inclusive min/max validation boundaries', () => {
    const baseUrl = 'https://api.example.com/health';

    // Name length boundaries
    expect(createMonitorSchema.safeParse({ name: 'A', url: baseUrl }).success).toBe(true);
    expect(createMonitorSchema.safeParse({ name: 'A'.repeat(100), url: baseUrl }).success).toBe(true);
    expect(createMonitorSchema.safeParse({ name: 'A'.repeat(101), url: baseUrl }).success).toBe(false);

    // URL length boundary (2048 max)
    const pad = 'a'.repeat(2048 - baseUrl.length - 3);
    expect(createMonitorSchema.safeParse({ name: 'URL Ok', url: `${baseUrl}?p=${pad}` }).success).toBe(true);
    expect(createMonitorSchema.safeParse({ name: 'URL Long', url: `${baseUrl}?p=${pad}x` }).success).toBe(false);

    // Interval boundaries (15..86400)
    expect(
      createMonitorSchema.safeParse({ name: 'Min Int', url: baseUrl, intervalSeconds: 15, timeoutMs: 1000 }).success,
    ).toBe(true);
    expect(
      createMonitorSchema.safeParse({ name: 'Low Int', url: baseUrl, intervalSeconds: 14, timeoutMs: 1000 }).success,
    ).toBe(false);
    expect(
      createMonitorSchema.safeParse({ name: 'Max Int', url: baseUrl, intervalSeconds: 86400 }).success,
    ).toBe(true);
    expect(
      createMonitorSchema.safeParse({ name: 'High Int', url: baseUrl, intervalSeconds: 86401 }).success,
    ).toBe(false);

    // Timeout boundaries (1000..30000)
    expect(
      createMonitorSchema.safeParse({ name: 'Min Timeout', url: baseUrl, intervalSeconds: 60, timeoutMs: 1000 }).success,
    ).toBe(true);
    expect(
      createMonitorSchema.safeParse({ name: 'Low Timeout', url: baseUrl, intervalSeconds: 60, timeoutMs: 999 }).success,
    ).toBe(false);
    expect(
      createMonitorSchema.safeParse({ name: 'Max Timeout', url: baseUrl, intervalSeconds: 60, timeoutMs: 30000 }).success,
    ).toBe(true);
    expect(
      createMonitorSchema.safeParse({ name: 'High Timeout', url: baseUrl, intervalSeconds: 60, timeoutMs: 30001 }).success,
    ).toBe(false);

    // Expected HTTP status code boundaries (100..599)
    expect(
      createMonitorSchema.safeParse({ name: 'Min Code', url: baseUrl, expectedStatusMin: 100, expectedStatusMax: 599 }).success,
    ).toBe(true);
    expect(
      createMonitorSchema.safeParse({ name: 'Low Code', url: baseUrl, expectedStatusMin: 99, expectedStatusMax: 299 }).success,
    ).toBe(false);
    expect(
      createMonitorSchema.safeParse({ name: 'High Code', url: baseUrl, expectedStatusMin: 200, expectedStatusMax: 600 }).success,
    ).toBe(false);
  });
});
