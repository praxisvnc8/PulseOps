export type HttpMethod = 'GET' | 'HEAD';
export type MonitorStatus = 'PENDING' | 'UP' | 'DOWN' | 'PAUSED' | 'UNKNOWN';
export type CheckOutcome = 'UP' | 'DOWN';
export type CheckSource = 'AUTO' | 'MANUAL';
export type IncidentStatus = 'OPEN' | 'RESOLVED';
export type TimeRangeKey = '1h' | '24h' | '7d';

export type FailureCategory =
  | 'HTTP_ERROR'
  | 'TIMEOUT'
  | 'DNS_ERROR'
  | 'CONNECTION_ERROR'
  | 'TLS_ERROR'
  | 'SECURITY_BLOCKED'
  | 'UNKNOWN_ERROR';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiSuccessResponse<T, M = Record<string, unknown>> {
  success: true;
  data: T;
  meta?: M;
}

export interface ApiErrorDetail {
  location?: string;
  field?: string;
  message: string;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
  };
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  uptimeSeconds: number;
  timestamp: string;
  database: 'connected' | 'connecting' | 'disconnecting' | 'disconnected';
}

export interface Monitor {
  id: string;
  name: string;
  url: string;
  description: string;
  method: HttpMethod;
  intervalSeconds: number;
  timeoutMs: number;
  expectedStatusMin: number;
  expectedStatusMax: number;
  enabled: boolean;
  currentStatus: MonitorStatus;
  lastCheckedAt: string | null;
  nextCheckAt: string | null;
  latestResponseTimeMs: number | null;
  latestStatusCode: number | null;
  checkInProgress: boolean;
  uptimePercentage?: number | null;
  totalChecksInRange?: number;
  createdAt: string;
  updatedAt: string;
}

export interface MonitorMetrics {
  range: TimeRangeKey;
  totalChecks: number;
  successfulChecks: number;
  failedChecks: number;
  uptimePercentage: number | null;
  avgResponseTimeMs: number | null;
  minResponseTimeMs: number | null;
  maxResponseTimeMs: number | null;
  lastCheckedAt: string | null;
}

export interface LatencyPoint {
  checkedAt: string;
  responseTimeMs: number | null;
  status: CheckOutcome;
  statusCode: number | null;
  failureCategory: FailureCategory | null;
}

export interface Incident {
  id: string;
  monitorId: string;
  monitorName: string;
  monitorUrl: string;
  status: IncidentStatus;
  startedAt: string;
  resolvedAt: string | null;
  durationMs: number | null;
  reason: string;
}

export interface MonitorDetail {
  monitor: Monitor;
  metrics: MonitorMetrics;
  latencySeries: LatencyPoint[];
  recentIncidents: Incident[];
}

export interface CheckResult {
  id: string;
  monitorId: string;
  status: CheckOutcome;
  statusCode: number | null;
  responseTimeMs: number;
  failureCategory: FailureCategory | null;
  errorMessage: string | null;
  source: CheckSource;
  checkedAt: string;
}

export interface TrendBucket {
  timestamp: string;
  avgResponseTimeMs: number | null;
  uptimePercentage: number | null;
  totalChecks: number;
  failedChecks: number;
}

export interface RecentActivityItem {
  id: string;
  monitorId: string;
  monitorName: string;
  status: CheckOutcome;
  statusCode: number | null;
  responseTimeMs: number;
  failureCategory: FailureCategory | null;
  errorMessage: string | null;
  source: CheckSource;
  checkedAt: string;
}

export interface DashboardStats {
  range: TimeRangeKey;
  since: string;
  until: string;
  uptimeFormula: string;
  counts: {
    total: number;
    up: number;
    down: number;
    paused: number;
    pending: number;
    unknown: number;
  };
  metrics: {
    totalChecks: number;
    successfulChecks: number;
    failedChecks: number;
    uptimePercentage: number | null;
    avgResponseTimeMs: number | null;
  };
  latencyTrend: TrendBucket[];
  recentIncidents: Incident[];
  recentActivity: RecentActivityItem[];
}

export interface CreateMonitorPayload {
  name: string;
  url: string;
  description?: string;
  method: HttpMethod;
  intervalSeconds: number;
  timeoutMs: number;
  expectedStatusMin: number;
  expectedStatusMax: number;
  enabled: boolean;
}

export interface UpdateMonitorPayload {
  name?: string;
  url?: string;
  description?: string;
  method?: HttpMethod;
  intervalSeconds?: number;
  timeoutMs?: number;
  expectedStatusMin?: number;
  expectedStatusMax?: number;
  enabled?: boolean;
  confirmReset?: boolean;
}

export interface ManualCheckResult {
  skipped: boolean;
  reason?: string;
  checkResult?: CheckResult;
  monitorStatus?: MonitorStatus;
}
