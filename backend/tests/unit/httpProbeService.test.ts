import net from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { probeHttpEndpoint } from '../../src/services/httpProbeService';
import * as ipSecurity from '../../src/utils/ipSecurity';
import { startFixtureServer, type FixtureServer } from '../helpers/fixtureServer';

async function getClosedPort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to get port'));
        return;
      }
      const { port } = addr;
      server.close(() => resolve(port));
    });
  });
}

describe('httpProbeService', () => {
  let fixture: FixtureServer;

  beforeAll(async () => {
    fixture = await startFixtureServer();
  });

  beforeEach(() => {
    fixture.resetHits();
  });

  afterAll(async () => {
    await fixture.close();
  });

  it('reports UP for expected 200 GET and 204 HEAD responses', async () => {
    const getResult = await probeHttpEndpoint({
      url: `${fixture.baseUrl}/ok`,
      method: 'GET',
      timeoutMs: 3000,
      expectedStatusMin: 200,
      expectedStatusMax: 299,
      allowPrivateTargets: true,
      maxResponseBytes: 65536,
    });
    expect(getResult.status).toBe('UP');
    expect(getResult.statusCode).toBe(200);
    expect(getResult.failureCategory).toBeNull();
    expect(getResult.responseTimeMs).toBeGreaterThanOrEqual(0);

    const headResult = await probeHttpEndpoint({
      url: `${fixture.baseUrl}/no-content`,
      method: 'HEAD',
      timeoutMs: 3000,
      expectedStatusMin: 200,
      expectedStatusMax: 299,
      allowPrivateTargets: true,
      maxResponseBytes: 65536,
    });
    expect(headResult.status).toBe('UP');
    expect(headResult.statusCode).toBe(204);
  });

  it('classifies HTTP 404 and 500 responses as DOWN with HTTP_ERROR', async () => {
    const res404 = await probeHttpEndpoint({
      url: `${fixture.baseUrl}/error-404`,
      method: 'GET',
      timeoutMs: 3000,
      expectedStatusMin: 200,
      expectedStatusMax: 299,
      allowPrivateTargets: true,
      maxResponseBytes: 65536,
    });
    expect(res404.status).toBe('DOWN');
    expect(res404.statusCode).toBe(404);
    expect(res404.failureCategory).toBe('HTTP_ERROR');

    const res500 = await probeHttpEndpoint({
      url: `${fixture.baseUrl}/error-500`,
      method: 'GET',
      timeoutMs: 3000,
      expectedStatusMin: 200,
      expectedStatusMax: 299,
      allowPrivateTargets: true,
      maxResponseBytes: 65536,
    });
    expect(res500.status).toBe('DOWN');
    expect(res500.statusCode).toBe(500);
    expect(res500.failureCategory).toBe('HTTP_ERROR');
  });

  it('does not follow HTTP redirects automatically', async () => {
    const result = await probeHttpEndpoint({
      url: `${fixture.baseUrl}/redirect`,
      method: 'GET',
      timeoutMs: 3000,
      expectedStatusMin: 200,
      expectedStatusMax: 299,
      allowPrivateTargets: true,
      maxResponseBytes: 65536,
    });

    expect(result.status).toBe('DOWN');
    expect(result.statusCode).toBe(302);
    expect(result.failureCategory).toBe('HTTP_ERROR');
    expect(result.errorMessage).toContain('redirects are disabled');
    expect(fixture.redirectTargetHits).toBe(0);
  });

  it('handles request timeouts cleanly', async () => {
    const result = await probeHttpEndpoint({
      url: `${fixture.baseUrl}/slow`,
      method: 'GET',
      timeoutMs: 200,
      expectedStatusMin: 200,
      expectedStatusMax: 299,
      allowPrivateTargets: true,
      maxResponseBytes: 65536,
    });

    expect(result.status).toBe('DOWN');
    expect(result.statusCode).toBeNull();
    expect(result.failureCategory).toBe('TIMEOUT');
  });

  it('handles connection refused cleanly', async () => {
    const closedPort = await getClosedPort();
    const result = await probeHttpEndpoint({
      url: `http://127.0.0.1:${closedPort}/health`,
      method: 'GET',
      timeoutMs: 2000,
      expectedStatusMin: 200,
      expectedStatusMax: 299,
      allowPrivateTargets: true,
      maxResponseBytes: 65536,
    });

    expect(result.status).toBe('DOWN');
    expect(result.statusCode).toBeNull();
    expect(result.failureCategory).toBe('CONNECTION_ERROR');
  });

  it('blocks private targets when allowPrivateTargets is false', async () => {
    const result = await probeHttpEndpoint({
      url: `${fixture.baseUrl}/ok`,
      method: 'GET',
      timeoutMs: 2000,
      expectedStatusMin: 200,
      expectedStatusMax: 299,
      allowPrivateTargets: false,
      maxResponseBytes: 65536,
    });

    expect(result.status).toBe('DOWN');
    expect(result.statusCode).toBeNull();
    expect(result.failureCategory).toBe('SECURITY_BLOCKED');
  });

  it('caps large response bodies without failing healthy status checks', async () => {
    const result = await probeHttpEndpoint({
      url: `${fixture.baseUrl}/large`,
      method: 'GET',
      timeoutMs: 3000,
      expectedStatusMin: 200,
      expectedStatusMax: 299,
      allowPrivateTargets: true,
      maxResponseBytes: 4096,
    });

    expect(result.status).toBe('UP');
    expect(result.statusCode).toBe(200);
  });

  it('respects custom expected HTTP status ranges', async () => {
    const result = await probeHttpEndpoint({
      url: `${fixture.baseUrl}/redirect`,
      method: 'GET',
      timeoutMs: 3000,
      expectedStatusMin: 300,
      expectedStatusMax: 399,
      allowPrivateTargets: true,
      maxResponseBytes: 65536,
    });

    expect(result.status).toBe('UP');
    expect(result.statusCode).toBe(302);
    expect(fixture.redirectTargetHits).toBe(0);
  });

  it('enforces end-to-end timeout during slow DNS resolution', async () => {
    const spy = vi.spyOn(ipSecurity, 'resolveAndValidateHost').mockImplementation(
      () =>
        new Promise((resolve) => {
          const timer = setTimeout(() => resolve([{ address: '93.184.216.34', family: 4 }]), 1000);
          timer.unref();
        }),
    );

    const started = Date.now();
    const result = await probeHttpEndpoint({
      url: 'https://slow-dns.example.com/health',
      method: 'GET',
      timeoutMs: 120,
      expectedStatusMin: 200,
      expectedStatusMax: 299,
      allowPrivateTargets: false,
      maxResponseBytes: 65536,
    });
    const elapsed = Date.now() - started;
    spy.mockRestore();

    expect(result.status).toBe('DOWN');
    expect(result.statusCode).toBeNull();
    expect(result.failureCategory).toBe('TIMEOUT');
    expect(result.errorMessage).toContain('DNS lookup');
    expect(elapsed).toBeLessThan(600);
  });

  it('categorizes ENOTFOUND and EAI_AGAIN DNS errors as DNS_ERROR', async () => {
    for (const code of ['ENOTFOUND', 'EAI_AGAIN'] as const) {
      const err = Object.assign(new Error(`getaddrinfo ${code}`), { code });
      const spy = vi.spyOn(ipSecurity, 'resolveAndValidateHost').mockRejectedValueOnce(err);

      const result = await probeHttpEndpoint({
        url: 'https://missing-host.invalid/health',
        method: 'GET',
        timeoutMs: 2000,
        expectedStatusMin: 200,
        expectedStatusMax: 299,
        allowPrivateTargets: false,
        maxResponseBytes: 65536,
      });
      spy.mockRestore();

      expect(result.status).toBe('DOWN');
      expect(result.statusCode).toBeNull();
      expect(result.failureCategory).toBe('DNS_ERROR');
      expect(result.errorMessage).toContain(code);
    }
  });
});
