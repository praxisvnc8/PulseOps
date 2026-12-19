import { useEffect, useState } from 'react';
import {
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Trash2,
  Zap,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmptyState, ErrorState, LoadingState } from '../components/FeedbackStates';
import { StatusBadge } from '../components/StatusBadge';
import { useToast } from '../components/ToastContext';
import {
  useDeleteMonitorMutation,
  useManualCheckMutation,
  useMonitorsQuery,
  usePauseMonitorMutation,
  useResumeMonitorMutation,
} from '../hooks/usePulseOps';
import { getErrorMessage } from '../services/apiClient';
import type { Monitor, MonitorStatus } from '../types/api';
import {
  cn,
  formatInterval,
  formatLatency,
  formatRelativeTime,
  formatUptime,
} from '../utils/format';

const STATUS_FILTERS: ReadonlyArray<{ value: MonitorStatus | 'ALL'; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'UP', label: 'UP' },
  { value: 'DOWN', label: 'DOWN' },
  { value: 'PENDING', label: 'PENDING' },
  { value: 'PAUSED', label: 'PAUSED' },
  { value: 'UNKNOWN', label: 'UNKNOWN' },
];

type SortOption = 'createdAt:desc' | 'name:asc' | 'status:asc' | 'responseTime:desc';

export function MonitorsPage() {
  const { notify } = useToast();
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<MonitorStatus | 'ALL'>('ALL');
  const [sortOption, setSortOption] = useState<SortOption>('createdAt:desc');
  const [deleteTarget, setDeleteTarget] = useState<Monitor | null>(null);
  const [checkingId, setCheckingId] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const [sortBy, sortOrder] = sortOption.split(':') as [
    'createdAt' | 'name' | 'status' | 'responseTime',
    'asc' | 'desc',
  ];

  const monitorsQuery = useMonitorsQuery({
    search: debouncedSearch || undefined,
    status: statusFilter === 'ALL' ? undefined : statusFilter,
    sortBy,
    sortOrder,
    range: '24h',
  });

  const deleteMutation = useDeleteMonitorMutation();
  const pauseMutation = usePauseMonitorMutation();
  const resumeMutation = useResumeMonitorMutation();
  const manualCheckMutation = useManualCheckMutation();

  const handleManualCheck = async (monitor: Monitor) => {
    setCheckingId(monitor.id);
    try {
      const result = await manualCheckMutation.mutateAsync(monitor.id);
      if (result.skipped) {
        notify({
          variant: 'info',
          title: `Check skipped for ${monitor.name}`,
          description: result.reason,
        });
      } else {
        const outcome = result.checkResult?.status ?? 'UNKNOWN';
        notify({
          variant: outcome === 'UP' ? 'success' : 'error',
          title: `${monitor.name} is ${outcome}`,
          description:
            result.checkResult?.statusCode !== null &&
            result.checkResult?.statusCode !== undefined
              ? `HTTP ${result.checkResult.statusCode} · ${formatLatency(result.checkResult.responseTimeMs)}`
              : result.checkResult?.errorMessage ?? undefined,
        });
      }
    } catch (err) {
      notify({
        variant: 'error',
        title: `Manual check failed`,
        description: getErrorMessage(err),
      });
    } finally {
      setCheckingId(null);
    }
  };

  const handleTogglePause = async (monitor: Monitor) => {
    try {
      if (monitor.enabled) {
        await pauseMutation.mutateAsync(monitor.id);
        notify({
          variant: 'info',
          title: `Paused ${monitor.name}`,
          description: 'Scheduled checks are stopped until resumed.',
        });
      } else {
        await resumeMutation.mutateAsync(monitor.id);
        notify({
          variant: 'success',
          title: `Resumed ${monitor.name}`,
          description: 'Monitor is queued for an immediate health check.',
        });
      }
    } catch (err) {
      notify({
        variant: 'error',
        title: monitor.enabled ? 'Failed to pause monitor' : 'Failed to resume monitor',
        description: getErrorMessage(err),
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) {
      return;
    }
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      notify({
        variant: 'success',
        title: `Deleted ${deleteTarget.name}`,
        description: 'Associated check history and incidents were removed.',
      });
      setDeleteTarget(null);
    } catch (err) {
      notify({
        variant: 'error',
        title: 'Failed to delete monitor',
        description: getErrorMessage(err),
      });
    }
  };

  const monitors = monitorsQuery.data ?? [];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#E6EDF3]">Monitors</h1>
          <p className="mt-0.5 text-sm text-[#8B949E]">
            Manage HTTP/HTTPS health checks, intervals, and manual probes
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void monitorsQuery.refetch()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B36] bg-[#11161D] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] transition hover:border-[#303A48] hover:bg-[#161C24]"
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5', monitorsQuery.isFetching && 'animate-spin')}
            />
            Refresh
          </button>
          <Link
            to="/monitors/new"
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-500"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Monitor
          </Link>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#232B36] bg-[#11161D] p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 lg:max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by name or URL..."
            className="w-full rounded-lg border border-[#232B36] bg-[#161C24] py-2 pr-3 pl-9 text-sm text-[#E6EDF3] placeholder-[#64748B] outline-none transition focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/30"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#232B36] bg-[#0E1319] p-0.5">
            {STATUS_FILTERS.map((filter) => {
              const active = statusFilter === filter.value;
              return (
                <button
                  key={filter.value}
                  type="button"
                  onClick={() => setStatusFilter(filter.value)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-[11px] font-medium transition',
                    active
                      ? 'bg-[#1F2733] text-[#E6EDF3]'
                      : 'text-[#8B949E] hover:text-[#E6EDF3]',
                  )}
                >
                  {filter.label}
                </button>
              );
            })}
          </div>

          <select
            value={sortOption}
            onChange={(e) => setSortOption(e.target.value as SortOption)}
            aria-label="Sort monitors"
            className="rounded-lg border border-[#232B36] bg-[#161C24] px-2.5 py-1.5 text-xs text-[#E6EDF3] outline-none focus:border-emerald-500/50"
          >
            <option value="createdAt:desc">Newest first</option>
            <option value="name:asc">Name (A–Z)</option>
            <option value="status:asc">Status</option>
            <option value="responseTime:desc">Slowest latency</option>
          </select>
        </div>
      </div>

      {/* List */}
      {monitorsQuery.isLoading ? (
        <LoadingState label="Loading monitors..." />
      ) : monitorsQuery.isError ? (
        <ErrorState
          title="Unable to load monitors"
          message={getErrorMessage(monitorsQuery.error)}
          onRetry={() => void monitorsQuery.refetch()}
        />
      ) : monitors.length === 0 ? (
        <EmptyState
          icon={<Radio className="h-5 w-5" />}
          title={
            debouncedSearch || statusFilter !== 'ALL'
              ? 'No matching monitors'
              : 'No monitors created yet'
          }
          description={
            debouncedSearch || statusFilter !== 'ALL'
              ? 'Try clearing your search query or selecting a different status filter.'
              : 'Add an HTTP or HTTPS endpoint to begin automated availability checks.'
          }
          action={
            debouncedSearch || statusFilter !== 'ALL' ? (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setStatusFilter('ALL');
                }}
                className="rounded-lg border border-[#232B36] bg-[#161C24] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] hover:bg-[#1C242E]"
              >
                Clear filters
              </button>
            ) : (
              <Link
                to="/monitors/new"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Monitor
              </Link>
            )
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#232B36] bg-[#11161D]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#232B36] bg-[#0E1319] text-[11px] font-medium tracking-wider text-[#64748B] uppercase">
                <tr>
                  <th className="px-5 py-3">Monitor</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Method / Interval</th>
                  <th className="px-4 py-3">Latency</th>
                  <th className="px-4 py-3">Uptime (24h)</th>
                  <th className="px-4 py-3">Last Check</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#232B36] tabular-nums">
                {monitors.map((monitor) => {
                  const isChecking = checkingId === monitor.id || monitor.checkInProgress;
                  return (
                    <tr key={monitor.id} className="transition hover:bg-[#161C24]/50">
                      <td className="max-w-xs px-5 py-3.5">
                        <Link
                          to={`/monitors/${monitor.id}`}
                          className="block truncate text-sm font-medium text-[#E6EDF3] transition hover:text-emerald-400"
                        >
                          {monitor.name}
                        </Link>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-[#64748B]">
                          {monitor.url}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={monitor.currentStatus} compact />
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[#8B949E]">
                        <span className="rounded border border-[#232B36] bg-[#161C24] px-1.5 py-0.5 text-[10px] text-[#E6EDF3]">
                          {monitor.method}
                        </span>
                        <span className="ml-2">{formatInterval(monitor.intervalSeconds)}</span>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[#E6EDF3]">
                        {formatLatency(monitor.latestResponseTimeMs)}
                        {monitor.latestStatusCode !== null && (
                          <span className="ml-1.5 text-[11px] text-[#64748B]">
                            ({monitor.latestStatusCode})
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-mono font-medium text-emerald-400">
                        {formatUptime(monitor.uptimePercentage)}
                      </td>
                      <td className="px-4 py-3.5 text-[#8B949E]">
                        {formatRelativeTime(monitor.lastCheckedAt)}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            disabled={!monitor.enabled || isChecking}
                            onClick={() => void handleManualCheck(monitor)}
                            title={
                              monitor.enabled
                                ? 'Run manual check'
                                : 'Resume monitor to run a manual check'
                            }
                            aria-label={`Check ${monitor.name} now`}
                            className="rounded-md border border-[#232B36] bg-[#161C24] p-1.5 text-[#E6EDF3] transition hover:border-emerald-500/40 hover:text-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {isChecking ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Zap className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleTogglePause(monitor)}
                            title={monitor.enabled ? 'Pause monitor' : 'Resume monitor'}
                            aria-label={
                              monitor.enabled
                                ? `Pause ${monitor.name}`
                                : `Resume ${monitor.name}`
                            }
                            className="rounded-md border border-[#232B36] bg-[#161C24] p-1.5 text-[#E6EDF3] transition hover:border-[#303A48] hover:bg-[#1C242E]"
                          >
                            {monitor.enabled ? (
                              <Pause className="h-3.5 w-3.5" />
                            ) : (
                              <Play className="h-3.5 w-3.5 text-emerald-400" />
                            )}
                          </button>
                          <Link
                            to={`/monitors/${monitor.id}/edit`}
                            title="Edit monitor"
                            aria-label={`Edit ${monitor.name}`}
                            className="rounded-md border border-[#232B36] bg-[#161C24] p-1.5 text-[#E6EDF3] transition hover:border-[#303A48] hover:bg-[#1C242E]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(monitor)}
                            title="Delete monitor"
                            aria-label={`Delete ${monitor.name}`}
                            className="rounded-md border border-[#232B36] bg-[#161C24] p-1.5 text-[#8B949E] transition hover:border-rose-500/40 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete monitor?"
        description={`Deleting "${deleteTarget?.name ?? ''}" permanently removes its configuration, check history, and incident records.`}
        confirmLabel="Delete monitor"
        variant="danger"
        isPending={deleteMutation.isPending}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
