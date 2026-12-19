import http from 'node:http';
import https from 'node:https';
import type { LookupAddress, LookupOptions } from 'node:dns';
import { performance } from 'node:perf_hooks';
import { URL } from 'node:url';
import type { CheckOutcome, FailureCategory } from '../models/CheckResult';
import {
  resolveAndValidateHost,
  SecurityBlockedError,
  stripIpv6Brackets,
  validateUrlSyntaxAndStaticTarget,
} from '../utils/ipSecurity';

export interface ProbeOptions {
  url: string;
  method: 'GET' | 'HEAD';
  timeoutMs: number;
  expectedStatusMin: number;
  expectedStatusMax: number;
  allowPrivateTargets: boolean;
  maxResponseBytes: number;
}

export interface ProbeResult {
  status: CheckOutcome;
  statusCode: number | null;
  responseTimeMs: number;
  failureCategory: FailureCategory | null;
  errorMessage: string | null;
  checkedAt: Date;
}

function classifyNetworkError(err: unknown): {
  category: FailureCategory;
  message: string;
} {
  if (err instanceof SecurityBlockedError) {
    return {
      category: 'SECURITY_BLOCKED',
      message: err.message,
    };
  }

  const nodeErr = err as NodeJS.ErrnoException;
  const code = nodeErr?.code ?? '';
  const rawMessage = nodeErr?.message ?? 'Unknown request error';

  if (code === 'ABORT_ERR' || code === 'ETIMEDOUT' || nodeErr?.name === 'AbortError') {
    return { category: 'TIMEOUT', message: `Request timed out` };
  }

  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'ENODATA') {
    return { category: 'DNS_ERROR', message: `DNS resolution failed (${code})` };
  }

  if (
    code.startsWith('ERR_TLS_') ||
    code.startsWith('UNABLE_TO_VERIFY_') ||
    code === 'CERT_HAS_EXPIRED' ||
    code === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
    code === 'ERR_SSL_PROTOCOL_ERROR' ||
    code === 'SELF_SIGNED_CERT_IN_CHAIN'
  ) {
    return { category: 'TLS_ERROR', message: `TLS handshake failed (${code})` };
  }

  if (
    code === 'ECONNREFUSED' ||
    code === 'ECONNRESET' ||
    code === 'EHOSTUNREACH' ||
    code === 'ENETUNREACH' ||
    code === 'EPIPE' ||
    code === 'ECONNABORTED'
  ) {
    return { category: 'CONNECTION_ERROR', message: `Connection failed (${code})` };
  }

  return {
    category: 'UNKNOWN_ERROR',
    message: rawMessage.slice(0, 300),
  };
}

class DnsTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`DNS lookup timed out after ${timeoutMs} ms`);
    this.name = 'DnsTimeoutError';
  }
}

/**
 * Enforces a bounded deadline on DNS resolution. Note: Node.js dns.lookup
 * wraps libc getaddrinfo and cannot forcefully cancel an in-progress OS lookup,
 * so the timer unblocks the probe deterministically within timeoutMs.
 */
async function resolveWithTimeout(
  hostname: string,
  allowPrivateTargets: boolean,
  timeoutMs: number,
): Promise<Array<{ address: string; family: 4 | 6 }>> {
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new DnsTimeoutError(timeoutMs));
    }, timeoutMs);
    timer.unref();
  });

  try {
    return await Promise.race([
      resolveAndValidateHost(hostname, allowPrivateTargets),
      timeoutPromise,
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/**
 * Performs a single HTTP/HTTPS probe without following redirects.
 * Pins the validated DNS address directly to the underlying socket lookup
 * to prevent DNS rebinding TOCTOU bypasses.
 */
export async function probeHttpEndpoint(options: ProbeOptions): Promise<ProbeResult> {
  const checkedAt = new Date();
  const startedAt = performance.now();

  const staticCheck = validateUrlSyntaxAndStaticTarget(options.url, options.allowPrivateTargets);
  if (!staticCheck.allowed) {
    return {
      status: 'DOWN',
      statusCode: null,
      responseTimeMs: Math.max(0, Math.round(performance.now() - startedAt)),
      failureCategory: 'SECURITY_BLOCKED',
      errorMessage: staticCheck.reason ?? 'Target blocked by security policy',
      checkedAt,
    };
  }

  const parsedUrl = new URL(options.url);
  const hostname = stripIpv6Brackets(parsedUrl.hostname);
  const deadlineAt = startedAt + options.timeoutMs;

  let validatedRecords: Array<{ address: string; family: 4 | 6 }>;
  try {
    const dnsRemainingMs = Math.max(1, Math.ceil(deadlineAt - performance.now()));
    validatedRecords = await resolveWithTimeout(
      hostname,
      options.allowPrivateTargets,
      dnsRemainingMs,
    );
  } catch (err) {
    if (err instanceof DnsTimeoutError) {
      return {
        status: 'DOWN',
        statusCode: null,
        responseTimeMs: Math.max(0, Math.round(performance.now() - startedAt)),
        failureCategory: 'TIMEOUT',
        errorMessage: `Request timed out after ${options.timeoutMs} ms during DNS lookup`,
        checkedAt,
      };
    }
    const classified = classifyNetworkError(err);
    return {
      status: 'DOWN',
      statusCode: null,
      responseTimeMs: Math.max(0, Math.round(performance.now() - startedAt)),
      failureCategory: classified.category,
      errorMessage: classified.message,
      checkedAt,
    };
  }

  const remainingTimeoutMs = Math.floor(deadlineAt - performance.now());
  if (remainingTimeoutMs <= 0) {
    return {
      status: 'DOWN',
      statusCode: null,
      responseTimeMs: Math.max(0, Math.round(performance.now() - startedAt)),
      failureCategory: 'TIMEOUT',
      errorMessage: `Request timed out after ${options.timeoutMs} ms`,
      checkedAt,
    };
  }

  const primary = validatedRecords[0];
  if (!primary) {
    return {
      status: 'DOWN',
      statusCode: null,
      responseTimeMs: Math.max(0, Math.round(performance.now() - startedAt)),
      failureCategory: 'DNS_ERROR',
      errorMessage: 'DNS resolution returned no usable addresses',
      checkedAt,
    };
  }

  return new Promise<ProbeResult>((resolve) => {
    let settled = false;
    let timedOut = false;

    const finish = (result: Omit<ProbeResult, 'responseTimeMs' | 'checkedAt'>): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve({
        ...result,
        responseTimeMs: Math.max(0, Math.round(performance.now() - startedAt)),
        checkedAt,
      });
    };

    const pinnedLookup = (
      _host: string,
      lookupOptions: LookupOptions | number,
      callback: (
        err: NodeJS.ErrnoException | null,
        address: string | LookupAddress[],
        family?: number,
      ) => void,
    ): void => {
      const wantsAll = typeof lookupOptions === 'object' && lookupOptions !== null && Boolean(lookupOptions.all);
      if (wantsAll) {
        callback(
          null,
          validatedRecords.map((r) => ({ address: r.address, family: r.family })),
        );
        return;
      }
      callback(null, primary.address, primary.family);
    };

    const isHttps = parsedUrl.protocol === 'https:';
    const transport = isHttps ? https : http;
    const defaultPort = isHttps ? 443 : 80;
    const port = parsedUrl.port ? Number(parsedUrl.port) : defaultPort;

    const requestOptions: https.RequestOptions = {
      protocol: parsedUrl.protocol,
      hostname,
      port,
      path: `${parsedUrl.pathname}${parsedUrl.search}`,
      method: options.method,
      headers: {
        'User-Agent': 'PulseOps-Monitor/1.0',
        Accept: '*/*',
        Connection: 'close',
      },
      agent: false,
      timeout: remainingTimeoutMs,
      lookup: pinnedLookup as https.RequestOptions['lookup'],
      ...(isHttps ? { servername: hostname } : {}),
    };

    const req = transport.request(requestOptions, (res) => {
      const statusCode = res.statusCode ?? null;
      const isExpectedStatus =
        statusCode !== null &&
        statusCode >= options.expectedStatusMin &&
        statusCode <= options.expectedStatusMax;

      let bytesRead = 0;

      const finalizeFromResponse = (): void => {
        if (isExpectedStatus) {
          finish({
            status: 'UP',
            statusCode,
            failureCategory: null,
            errorMessage: null,
          });
          return;
        }

        const isRedirect = statusCode !== null && statusCode >= 300 && statusCode < 400;
        const message = isRedirect
          ? `Unexpected redirect status ${statusCode} (redirects are disabled)`
          : statusCode !== null
            ? `Unexpected HTTP status ${statusCode} (expected ${options.expectedStatusMin}-${options.expectedStatusMax})`
            : 'Missing HTTP status code';

        finish({
          status: 'DOWN',
          statusCode,
          failureCategory: 'HTTP_ERROR',
          errorMessage: message,
        });
      };

      res.on('data', (chunk: Buffer) => {
        bytesRead += chunk.length;
        if (bytesRead >= options.maxResponseBytes) {
          // Stop draining once cap is reached; headers are already captured
          finalizeFromResponse();
          res.destroy();
        }
      });

      res.on('end', () => {
        finalizeFromResponse();
      });

      res.on('close', () => {
        finalizeFromResponse();
      });

      res.on('error', (err) => {
        if (settled) {
          return;
        }
        const classified = classifyNetworkError(err);
        finish({
          status: 'DOWN',
          statusCode,
          failureCategory: classified.category,
          errorMessage: classified.message,
        });
      });

      if (options.method === 'HEAD') {
        res.resume();
        finalizeFromResponse();
      }
    });

    const timer = setTimeout(() => {
      timedOut = true;
      req.destroy(new Error('TIMEOUT'));
      finish({
        status: 'DOWN',
        statusCode: null,
        failureCategory: 'TIMEOUT',
        errorMessage: `Request timed out after ${options.timeoutMs} ms`,
      });
    }, remainingTimeoutMs);

    req.on('timeout', () => {
      timedOut = true;
      req.destroy(new Error('TIMEOUT'));
      finish({
        status: 'DOWN',
        statusCode: null,
        failureCategory: 'TIMEOUT',
        errorMessage: `Request timed out after ${options.timeoutMs} ms`,
      });
    });

    req.on('error', (err) => {
      if (timedOut) {
        finish({
          status: 'DOWN',
          statusCode: null,
          failureCategory: 'TIMEOUT',
          errorMessage: `Request timed out after ${options.timeoutMs} ms`,
        });
        return;
      }
      const classified = classifyNetworkError(err);
      finish({
        status: 'DOWN',
        statusCode: null,
        failureCategory: classified.category,
        errorMessage: classified.message,
      });
    });

    req.end();
  });
}
