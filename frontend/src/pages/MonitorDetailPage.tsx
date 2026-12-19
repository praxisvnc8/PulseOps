import { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Trash2,
  Zap,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ErrorState, LoadingState } from '../components/FeedbackStates';
import { AvailabilityStrip, MonitorLatencyChart } from '../components/LatencyCharts';
import { PaginationControls } from '../components/PaginationControls';
import { StatusBadge } from '../components/StatusBadge';
import { TimeRangeSwitcher } from '../components/TimeRangeSwitcher';
import { useToast } from '../components/ToastContext';
import {
  useDeleteMonitorMutation,
  useManualCheckMutation,
  useMonitorChecksQuery,
  useMonitorDetailQuery,
  usePauseMonitorMutation,
  useResumeMonitorMutation,
} from '../hooks/usePulseOps';
import { getErrorMessage } from '../services/apiClient';
import type { TimeRangeKey } from '../types/api';
import {
  cn,
  formatDateTime,
  formatDuration,
  formatFailureCategory,
  formatInterval,
  formatLatency,
  formatOngoingDuration,
  formatRangeLabel,
  formatRelativeTime,
  formatUptime,
} from '../utils/format';

export function MonitorDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { notify } = useToast();
  const [range, setRange] = useState<TimeRangeKey>('24h');
  const [checksPage, setChecksPage] = useState(1);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const detailQuery = useMonitorDetailQuery(id, range);
  const checksQuery = useMonitorChecksQuery(id, checksPage, 15);
  const manualCheckMutation = useManualCheckMutation();
  const pauseMutation = usePauseMonitorMutation();
  const resumeMutation = useResumeMonitorMutation();
  const deleteMutation = useDeleteMonitorMutation();

  if (detailQuery.isLoading) {
    return <LoadingState label="Loading monitor details..." />;
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <div className="space-y-4">
        <Link
          to="/monitors"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8B949E] hover:text-[#E6EDF3]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Monitors
        </Link>
        <ErrorState
          title="Unable to load monitor"
          message={getErrorMessage(detailQuery.error)}
          onRetry={() => void detailQuery.refetch()}
        />
      </div>
    );
  }

  const { monitor, metrics, latencySeries, recentIncidents } = detailQuery.data;
  const isChecking = manualCheckMutation.isPending || monitor.checkInProgress;

  const handleManualCheck = async () => {
    try {
      const result = await manualCheckMutation.mutateAsync(monitor.id);
      if (result.skipped) {
        notify({
          variant: 'info',
          title: 'Check skipped',
          description: result.reason,
        });
      } else {
        const outcome = result.checkResult?.status ?? 'UNKNOWN';
        notify({
          variant: outcome === 'UP' ? 'success' : 'error',
          title: `Manual check completed: ${outcome}`,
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
        title: 'Manual check failed',
        description: getErrorMessage(err),
      });
    }
  };

  const handleTogglePause = async () => {
    try {
      if (monitor.enabled) {
        await pauseMutation.mutateAsync(monitor.id);
        notify({ variant: 'info', title: `Paused ${monitor.name}` });
      } else {
        await resumeMutation.mutateAsync(monitor.id);
        notify({
          variant: 'success',
          title: `Resumed ${monitor.name}`,
          description: 'Scheduled checks resumed and queued.',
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

  const handleDelete = async () => {
    try {
      await deleteMutation.mutateAsync(monitor.id);
      notify({ variant: 'success', title: `Deleted ${monitor.name}` });
      navigate('/monitors');
    } catch (err) {
      notify({
        variant: 'error',
        title: 'Failed to delete monitor',
        description: getErrorMessage(err),
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Top breadcrumb + actions */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <Link
            to="/monitors"
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-[#8B949E] transition hover:text-[#E6EDF3]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Monitors
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="truncate text-xl font-semibold tracking-tight text-[#E6EDF3]">
              {monitor.name}
            </h1>
            <StatusBadge status={monitor.currentStatus} />
          </div>
          <a
            href={monitor.url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex items-center gap-1.5 font-mono text-xs text-sky-400 hover:underline"
          >
            {monitor.url}
            <ExternalLink className="h-3 w-3" />
          </a>
          {monitor.description && (
            <p className="mt-2 max-w-2xl text-sm text-[#8B949E]">{monitor.description}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!monitor.enabled || isChecking}
            onClick={() => void handleManualCheck()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isChecking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Zap className="h-3.5 w-3.5" />
            )}
            {isChecking ? 'Checking...' : 'Check Now'}
          </button>
          <button
            type="button"
            onClick={() => void handleTogglePause()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B36] bg-[#11161D] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] transition hover:border-[#303A48] hover:bg-[#161C24]"
          >
            {monitor.enabled ? (
              <>
                <Pause className="h-3.5 w-3.5" />
                Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 text-emerald-400" />
                Resume
              </>
            )}
          </button>
          <Link
            to={`/monitors/${monitor.id}/edit`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B36] bg-[#11161D] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] transition hover:border-[#303A48] hover:bg-[#161C24]"
          >
            <Pencil className="h-3.5 w-3.5" />
            Edit
          </Link>
          <button
            type="button"
            onClick={() => setConfirmDeleteOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </button>
        </div>
      </div>

      {/* Config Summary Strip */}
      <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#232B36] bg-[#11161D] p-4 text-xs sm:grid-cols-3 lg:grid-cols-6">
        <div>
          <span className="block text-[11px] text-[#64748B]">Method</span>
          <span className="mt-1 block font-mono font-medium text-[#E6EDF3]">{monitor.method}</span>
        </div>
        <div>
          <span className="block text-[11px] text-[#64748B]">Interval</span>
          <span className="mt-1 block font-mono font-medium text-[#E6EDF3]">
            {formatInterval(monitor.intervalSeconds)}
          </span>
        </div>
        <div>
          <span className="block text-[11px] text-[#64748B]">Timeout</span>
          <span className="mt-1 block font-mono font-medium text-[#E6EDF3]">
            {formatLatency(monitor.timeoutMs)}
          </span>
        </div>
        <div>
          <span className="block text-[11px] text-[#64748B]">Expected Status</span>
          <span className="mt-1 block font-mono font-medium text-[#E6EDF3]">
            {monitor.expectedStatusMin}–{monitor.expectedStatusMax}
          </span>
        </div>
        <div>
          <span className="block text-[11px] text-[#64748B]">Latest HTTP</span>
          <span className="mt-1 block font-mono font-medium text-[#E6EDF3]">
            {monitor.latestStatusCode ?? 'N/A'}
          </span>
        </div>
        <div>
          <span className="block text-[11px] text-[#64748B]">Last Checked</span>
          <span className="mt-1 block font-medium text-[#E6EDF3]">
            {formatRelativeTime(monitor.lastCheckedAt)}
          </span>
        </div>
      </div>

      {/* Time Range & Performance KPIs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[#8B949E]">
          Performance analytics · {formatRangeLabel(range)}
        </p>
        <div className="flex items-center gap-2">
          <TimeRangeSwitcher value={range} onChange={setRange} />
          <button
            type="button"
            onClick={() => {
              void detailQuery.refetch();
              void checksQuery.refetch();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B36] bg-[#11161D] px-2.5 py-1.5 text-xs text-[#E6EDF3] hover:bg-[#161C24]"
            aria-label="Refresh monitor data"
          >
            <RefreshCw
              className={cn(
                'h-3.5 w-3.5',
                (detailQuery.isFetching || checksQuery.isFetching) && 'animate-spin',
              )}
            />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-[#232B36] bg-[#11161D] p-4">
          <span className="text-xs text-[#8B949E]">Uptime</span>
          <p className="mt-2 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
            {formatUptime(metrics.uptimePercentage)}
          </p>
          <p className="mt-1 text-[11px] text-[#64748B] tabular-nums">
            {metrics.successfulChecks} / {metrics.totalChecks} checks passed
          </p>
        </div>
        <div className="rounded-xl border border-[#232B36] bg-[#11161D] p-4">
          <span className="text-xs text-[#8B949E]">Average Latency</span>
          <p className="mt-2 font-mono text-2xl font-semibold text-sky-400 tabular-nums">
            {formatLatency(metrics.avgResponseTimeMs)}
          </p>
          <p className="mt-1 text-[11px] text-[#64748B]">Successful checks only</p>
        </div>
        <div className="rounded-xl border border-[#232B36] bg-[#11161D] p-4">
          <span className="text-xs text-[#8B949E]">Min / Max Latency</span>
          <p className="mt-2 font-mono text-lg font-semibold text-[#E6EDF3] tabular-nums">
            {formatLatency(metrics.minResponseTimeMs)} /{' '}
            {formatLatency(metrics.maxResponseTimeMs)}
          </p>
          <p className="mt-1 text-[11px] text-[#64748B]">Successful response range</p>
        </div>
        <div className="rounded-xl border border-[#232B36] bg-[#11161D] p-4">
          <span className="text-xs text-[#8B949E]">Failed Checks</span>
          <p
            className={cn(
              'mt-2 font-mono text-2xl font-semibold tabular-nums',
              metrics.failedChecks > 0 ? 'text-rose-400' : 'text-[#E6EDF3]',
            )}
          >
            {metrics.failedChecks}
          </p>
          <p className="mt-1 text-[11px] text-[#64748B]">In {formatRangeLabel(range)}</p>
        </div>
      </div>

      {/* Availability Strip & Latency Chart */}
      <div className="space-y-4 rounded-xl border border-[#232B36] bg-[#11161D] p-5">
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#E6EDF3]">Recent Availability</h2>
            <span className="text-[11px] text-[#64748B]">
              Last {latencySeries.length} checks (hover for details)
            </span>
          </div>
          <AvailabilityStrip data={latencySeries} />
        </div>

        <div className="border-t border-[#232B36] pt-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#E6EDF3]">Response Time History</h2>
            <span className="text-[11px] text-[#64748B]">
              Gaps indicate failed checks (excluded from latency curve)
            </span>
          </div>
          <MonitorLatencyChart data={latencySeries} range={range} />
        </div>
      </div>

      {/* Incidents for this Monitor */}
      <div className="rounded-xl border border-[#232B36] bg-[#11161D]">
        <div className="border-b border-[#232B36] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[#E6EDF3]">Recent Incidents</h2>
        </div>
        {recentIncidents.length === 0 ? (
          <div className="flex items-center gap-2 px-5 py-8 text-xs text-[#8B949E]">
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            No incidents recorded for this monitor.
          </div>
        ) : (
          <div className="divide-y divide-[#232B36]">
            {recentIncidents.map((incident) => (
              <div
                key={incident.id}
                className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <StatusBadge status={incident.status} compact />
                    <span className="truncate text-xs font-medium text-[#E6EDF3]">
                      {incident.reason}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#64748B] tabular-nums">
                    Started {formatDateTime(incident.startedAt)}
                    {incident.resolvedAt
                      ? ` · Resolved ${formatDateTime(incident.resolvedAt)}`
                      : ''}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-xs text-[#8B949E] tabular-nums">
                  {incident.status === 'OPEN'
                    ? `Ongoing (${formatOngoingDuration(incident.startedAt)})`
                    : formatDuration(incident.durationMs)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Paginated Check Results */}
      <div className="overflow-hidden rounded-xl border border-[#232B36] bg-[#11161D]">
        <div className="border-b border-[#232B36] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[#E6EDF3]">Check History</h2>
        </div>
        {checksQuery.isLoading ? (
          <div className="p-6 text-center text-xs text-[#8B949E]">Loading check history...</div>
        ) : checksQuery.isError ? (
          <div className="p-6 text-center text-xs text-rose-400">
            {getErrorMessage(checksQuery.error)}
          </div>
        ) : (checksQuery.data?.items.length ?? 0) === 0 ? (
          <div className="p-8 text-center text-xs text-[#64748B]">
            No completed check results stored yet.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#232B36] bg-[#0E1319] text-[11px] font-medium tracking-wider text-[#64748B] uppercase">
                  <tr>
                    <th className="px-5 py-2.5">Timestamp</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">HTTP Code</th>
                    <th className="px-4 py-2.5">Response Time</th>
                    <th className="px-4 py-2.5">Source</th>
                    <th className="px-4 py-2.5">Category</th>
                    <th className="px-5 py-2.5">Error Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#232B36] tabular-nums">
                  {checksQuery.data?.items.map((check) => (
                    <tr key={check.id} className="hover:bg-[#161C24]/50">
                      <td className="whitespace-nowrap px-5 py-2.5 text-[#8B949E]">
                        {formatDateTime(check.checkedAt)}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusBadge status={check.status} compact />
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[#E6EDF3]">
                        {check.statusCode ?? '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[#E6EDF3]">
                        {formatLatency(check.responseTimeMs)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="rounded border border-[#232B36] bg-[#161C24] px-1.5 py-0.5 font-mono text-[10px] text-[#8B949E]">
                          {check.source}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-[#8B949E]">
                        {formatFailureCategory(check.failureCategory)}
                      </td>
                      <td className="max-w-sm truncate px-5 py-2.5 text-[#8B949E]">
                        {check.errorMessage ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {checksQuery.data?.meta && (
              <PaginationControls
                meta={checksQuery.data.meta}
                onPageChange={setChecksPage}
              />
            )}
          </>
        )}
      </div>

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Delete monitor?"
        description={`Deleting "${monitor.name}" permanently removes its configuration, check history, and incident records.`}
        confirmLabel="Delete monitor"
        variant="danger"
        isPending={deleteMutation.isPending}
        onConfirm={() => void handleDelete()}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </div>
  );
}
