import type { ApiErrorDetail, ApiErrorResponse, ApiSuccessResponse } from '../types/api';

const BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/v1';

export class ApiClientError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: ApiErrorDetail[];

  constructor(statusCode: number, code: string, message: string, details?: ApiErrorDetail[]) {
    super(message);
    this.name = 'ApiClientError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  signal?: AbortSignal;
  /** Optional non-2xx statuses to return as structured payloads (e.g., 503 degraded health). */
  allowStatuses?: number[];
}

function buildUrl(path: string, query?: RequestOptions['query']): string {
  const cleanBase = BASE_URL.endsWith('/') ? BASE_URL.slice(0, -1) : BASE_URL;
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const fullPath = `${cleanBase}${cleanPath}`;

  if (!query) {
    return fullPath;
  }

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `${fullPath}?${qs}` : fullPath;
}

export async function apiRequest<T, M = Record<string, unknown>>(
  path: string,
  options: RequestOptions = {},
): Promise<ApiSuccessResponse<T, M>> {
  const url = buildUrl(path, options.query);
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new ApiClientError(
      0,
      'NETWORK_ERROR',
      'Unable to reach the PulseOps backend API. Verify the server is running.',
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiClientError(
      response.status,
      'INVALID_RESPONSE',
      `Unexpected response from server (HTTP ${response.status})`,
    );
  }

  const isAllowedErrorStatus =
    Boolean(options.allowStatuses?.includes(response.status)) &&
    typeof payload === 'object' &&
    payload !== null &&
    'data' in payload;

  if (!response.ok && !isAllowedErrorStatus) {
    const errPayload = payload as Partial<ApiErrorResponse>;
    throw new ApiClientError(
      response.status,
      errPayload.error?.code ?? 'REQUEST_FAILED',
      errPayload.error?.message ?? `Request failed with status ${response.status}`,
      errPayload.error?.details,
    );
  }

  return payload as ApiSuccessResponse<T, M>;
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiClientError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return 'An unexpected error occurred';
}
