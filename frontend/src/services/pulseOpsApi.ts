import type {
  CheckResult,
  CreateMonitorPayload,
  DashboardStats,
  HealthResponse,
  Incident,
  IncidentStatus,
  ManualCheckResult,
  Monitor,
  MonitorDetail,
  MonitorStatus,
  PaginationMeta,
  TimeRangeKey,
  UpdateMonitorPayload,
} from '../types/api';
import { apiRequest } from './apiClient';

export interface ListMonitorsParams {
  search?: string;
  status?: MonitorStatus;
  sortBy?: 'name' | 'status' | 'responseTime' | 'lastCheckedAt' | 'createdAt';
  sortOrder?: 'asc' | 'desc';
  range?: TimeRangeKey;
}

export interface ListIncidentsParams {
  page?: number;
  limit?: number;
  status?: IncidentStatus;
  monitorId?: string;
}

export const pulseOpsApi = {
  async getHealth(): Promise<HealthResponse> {
    const res = await apiRequest<HealthResponse>('/health');
    return res.data;
  },

  async getDashboardStats(range: TimeRangeKey): Promise<DashboardStats> {
    const res = await apiRequest<DashboardStats>('/dashboard/stats', { query: { range } });
    return res.data;
  },

  async listMonitors(params: ListMonitorsParams = {}): Promise<Monitor[]> {
    const res = await apiRequest<Monitor[]>('/monitors', {
      query: {
        search: params.search,
        status: params.status,
        sortBy: params.sortBy,
        sortOrder: params.sortOrder,
        range: params.range,
      },
    });
    return res.data;
  },

  async getMonitorDetail(id: string, range: TimeRangeKey): Promise<MonitorDetail> {
    const res = await apiRequest<MonitorDetail>(`/monitors/${id}`, { query: { range } });
    return res.data;
  },

  async createMonitor(payload: CreateMonitorPayload): Promise<Monitor> {
    const res = await apiRequest<Monitor>('/monitors', {
      method: 'POST',
      body: payload,
    });
    return res.data;
  },

  async updateMonitor(
    id: string,
    payload: UpdateMonitorPayload,
  ): Promise<{ monitor: Monitor; historyReset: boolean }> {
    const res = await apiRequest<Monitor, { historyReset: boolean }>(`/monitors/${id}`, {
      method: 'PATCH',
      body: payload,
    });
    return {
      monitor: res.data,
      historyReset: Boolean(res.meta?.historyReset),
    };
  },

  async deleteMonitor(id: string): Promise<void> {
    await apiRequest(`/monitors/${id}`, { method: 'DELETE' });
  },

  async pauseMonitor(id: string): Promise<Monitor> {
    const res = await apiRequest<Monitor>(`/monitors/${id}/pause`, { method: 'POST' });
    return res.data;
  },

  async resumeMonitor(id: string): Promise<Monitor> {
    const res = await apiRequest<Monitor>(`/monitors/${id}/resume`, { method: 'POST' });
    return res.data;
  },

  async triggerManualCheck(id: string): Promise<ManualCheckResult> {
    const res = await apiRequest<ManualCheckResult>(`/monitors/${id}/check`, {
      method: 'POST',
    });
    return res.data;
  },

  async getMonitorChecks(
    id: string,
    page: number,
    limit = 15,
  ): Promise<{ items: CheckResult[]; meta: PaginationMeta }> {
    const res = await apiRequest<CheckResult[], PaginationMeta>(`/monitors/${id}/checks`, {
      query: { page, limit },
    });
    return {
      items: res.data,
      meta: res.meta ?? { page, limit, total: res.data.length, totalPages: 1 },
    };
  },

  async getMonitorIncidents(
    id: string,
    page: number,
    limit = 10,
  ): Promise<{ items: Incident[]; meta: PaginationMeta }> {
    const res = await apiRequest<Incident[], PaginationMeta>(`/monitors/${id}/incidents`, {
      query: { page, limit },
    });
    return {
      items: res.data,
      meta: res.meta ?? { page, limit, total: res.data.length, totalPages: 1 },
    };
  },

  async listIncidents(
    params: ListIncidentsParams = {},
  ): Promise<{ items: Incident[]; meta: PaginationMeta }> {
    const res = await apiRequest<Incident[], PaginationMeta>('/incidents', {
      query: {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
        status: params.status,
        monitorId: params.monitorId,
      },
    });
    return {
      items: res.data,
      meta: res.meta ?? { page: 1, limit: 20, total: res.data.length, totalPages: 1 },
    };
  },
};
