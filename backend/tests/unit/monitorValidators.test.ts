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
});
