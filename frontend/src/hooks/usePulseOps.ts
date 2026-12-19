import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  pulseOpsApi,
  type ListIncidentsParams,
  type ListMonitorsParams,
} from '../services/pulseOpsApi';
import type {
  CreateMonitorPayload,
  TimeRangeKey,
  UpdateMonitorPayload,
} from '../types/api';

export const queryKeys = {
  health: ['health'] as const,
  dashboard: (range: TimeRangeKey) => ['dashboard', range] as const,
  monitors: (params: ListMonitorsParams) => ['monitors', params] as const,
  monitorDetail: (id: string, range: TimeRangeKey) => ['monitor', id, range] as const,
  monitorChecks: (id: string, page: number, limit: number) =>
    ['monitor-checks', id, page, limit] as const,
  monitorIncidents: (id: string, page: number, limit: number) =>
    ['monitor-incidents', id, page, limit] as const,
  incidents: (params: ListIncidentsParams) => ['incidents', params] as const,
};

export function useHealthQuery() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: () => pulseOpsApi.getHealth(),
    refetchInterval: 20_000,
    retry: 1,
  });
}

export function useDashboardQuery(range: TimeRangeKey) {
  return useQuery({
    queryKey: queryKeys.dashboard(range),
    queryFn: () => pulseOpsApi.getDashboardStats(range),
    refetchInterval: 15_000,
  });
}

export function useMonitorsQuery(params: ListMonitorsParams) {
  return useQuery({
    queryKey: queryKeys.monitors(params),
    queryFn: () => pulseOpsApi.listMonitors(params),
    refetchInterval: 15_000,
  });
}

export function useMonitorDetailQuery(id: string | undefined, range: TimeRangeKey) {
  return useQuery({
    queryKey: queryKeys.monitorDetail(id ?? '', range),
    queryFn: () => pulseOpsApi.getMonitorDetail(id ?? '', range),
    enabled: Boolean(id),
    refetchInterval: 15_000,
  });
}

export function useMonitorChecksQuery(id: string | undefined, page: number, limit = 15) {
  return useQuery({
    queryKey: queryKeys.monitorChecks(id ?? '', page, limit),
    queryFn: () => pulseOpsApi.getMonitorChecks(id ?? '', page, limit),
    enabled: Boolean(id),
    refetchInterval: 15_000,
  });
}

export function useMonitorIncidentsQuery(id: string | undefined, page: number, limit = 10) {
  return useQuery({
    queryKey: queryKeys.monitorIncidents(id ?? '', page, limit),
    queryFn: () => pulseOpsApi.getMonitorIncidents(id ?? '', page, limit),
    enabled: Boolean(id),
    refetchInterval: 15_000,
  });
}

export function useIncidentsQuery(params: ListIncidentsParams) {
  return useQuery({
    queryKey: queryKeys.incidents(params),
    queryFn: () => pulseOpsApi.listIncidents(params),
    refetchInterval: 15_000,
  });
}

function useInvalidateMonitoringData() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['monitors'] });
    void queryClient.invalidateQueries({ queryKey: ['monitor'] });
    void queryClient.invalidateQueries({ queryKey: ['monitor-checks'] });
    void queryClient.invalidateQueries({ queryKey: ['monitor-incidents'] });
    void queryClient.invalidateQueries({ queryKey: ['incidents'] });
  };
}

export function useCreateMonitorMutation() {
  const invalidate = useInvalidateMonitoringData();
  return useMutation({
    mutationFn: (payload: CreateMonitorPayload) => pulseOpsApi.createMonitor(payload),
    onSuccess: invalidate,
  });
}

export function useUpdateMonitorMutation(id: string) {
  const invalidate = useInvalidateMonitoringData();
  return useMutation({
    mutationFn: (payload: UpdateMonitorPayload) => pulseOpsApi.updateMonitor(id, payload),
    onSuccess: invalidate,
  });
}

export function useDeleteMonitorMutation() {
  const invalidate = useInvalidateMonitoringData();
  return useMutation({
    mutationFn: (id: string) => pulseOpsApi.deleteMonitor(id),
    onSuccess: invalidate,
  });
}

export function usePauseMonitorMutation() {
  const invalidate = useInvalidateMonitoringData();
  return useMutation({
    mutationFn: (id: string) => pulseOpsApi.pauseMonitor(id),
    onSuccess: invalidate,
  });
}

export function useResumeMonitorMutation() {
  const invalidate = useInvalidateMonitoringData();
  return useMutation({
    mutationFn: (id: string) => pulseOpsApi.resumeMonitor(id),
    onSuccess: invalidate,
  });
}

export function useManualCheckMutation() {
  const invalidate = useInvalidateMonitoringData();
  return useMutation({
    mutationFn: (id: string) => pulseOpsApi.triggerManualCheck(id),
    onSuccess: invalidate,
  });
}
