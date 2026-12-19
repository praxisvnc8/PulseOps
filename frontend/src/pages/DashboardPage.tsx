import { useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Clock,
  PauseCircle,
  Plus,
  Radio,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingState } from '../components/FeedbackStates';
import { DashboardTrendChart } from '../components/LatencyCharts';
import { StatusBadge } from '../components/StatusBadge';
import { TimeRangeSwitcher } from '../components/TimeRangeSwitcher';
import { useDashboardQuery, useMonitorsQuery } from '../hooks/usePulseOps';
import { getErrorMessage } from '../services/apiClient';
import type { TimeRangeKey } from '../types/api';
import {
  cn,
  formatDuration,
  formatFailureCategory,
  formatLatency,
  formatOngoingDuration,
  formatRangeLabel,
  formatRelativeTime,
  formatUptime,
} from '../utils/format';

export function DashboardPage() {
  const [range, setRange] = useState<TimeRangeKey>('24h');
  const statsQuery = useDashboardQuery(range);
  const monitorsQuery = useMonitorsQuery({ range, sortBy: 'createdAt', sortOrder: 'desc' });

  const isRefreshing = statsQuery.isFetching || monitorsQuery.isFetching;

  const handleRefresh = () => {
    void statsQuery.refetch();
    void monitorsQuery.refetch();
  };

  if (statsQuery.isLoading) {
    return <LoadingState label="Loading PulseOps dashboard..." />;
  }

  if (statsQuery.isError) {
    return (
      <ErrorState
        title="Unable to load dashboard"
        message={getErrorMessage(statsQuery.error)}
        onRetry={handleRefresh}
      />
    );
  }

  const stats = statsQuery.data;
  if (!stats) {
    return null;
  }

  const monitors = monitorsQuery.data ?? [];
  const kpis = [
    {
      label: 'Total Monitors',
      value: String(stats.counts.total),
      sub: `${stats.counts.pending + stats.counts.unknown} pending/unknown`,
      icon: Radio,
      accent: 'text-[#E6EDF3]',
    },
    {
      label: 'Operational (UP)',
      value: String(stats.counts.up),
      sub: 'Passing latest check',
      icon: CheckCircle2,
      accent: 'text-emerald-400',
    },
    {
      label: 'Unavailable (DOWN)',
      value: String(stats.counts.down),
      sub: 'Failing latest check',
      icon: XCircle,
      accent: 'text-rose-400',
    },
    {
      label: 'Paused',
      value: String(stats.counts.paused),
      sub: 'Scheduled checks off',
      icon: PauseCircle,
      accent: 'text-slate-300',
    },
    {
      label: 'Avg Response',
      value: formatLatency(stats.metrics.avgResponseTimeMs),
      sub: 'Successful checks only',
      icon: Clock,
      accent: 'text-sky-400',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#E6EDF3]">
            Dashboard Overview
          </h1>
          <p className="mt-0.5 text-sm text-[#8B949E]">
            Live service availability and latency metrics · {formatRangeLabel(range)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <TimeRangeSwitcher value={range} onChange={setRange} />
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#232B36] bg-[#11161D] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] transition hover:border-[#303A48] hover:bg-[#161C24]"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isRefreshing && 'animate-spin')} />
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

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-xl border border-[#232B36] bg-[#11161D] p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#8B949E]">{kpi.label}</span>
                <Icon className={cn('h-4 w-4 shrink-0', kpi.accent)} />
              </div>
              <p className={cn('mt-2 font-mono text-2xl font-semibold tabular-nums', kpi.accent)}>
                {kpi.value}
              </p>
              <p className="mt-1 text-[11px] text-[#64748B]">{kpi.sub}</p>
            </div>
          );
        })}
      </div>

      {/* Uptime Banner + Latency Chart */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="flex flex-col justify-between rounded-xl border border-[#232B36] bg-[#11161D] p-5">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium tracking-wider text-[#8B949E] uppercase">
                Aggregate Uptime
              </span>
              <span className="rounded-md border border-[#232B36] bg-[#161C24] px-2 py-0.5 text-[11px] text-[#8B949E]">
                {range}
              </span>
            </div>
            <p className="mt-3 font-mono text-4xl font-semibold tracking-tight text-[#E6EDF3] tabular-nums">
              {formatUptime(stats.metrics.uptimePercentage)}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-[#64748B]">
              {stats.metrics.totalChecks === 0
                ? 'Insufficient data: no completed checks in this time window.'
                : `${stats.metrics.successfulChecks} successful / ${stats.metrics.totalChecks} total checks (${stats.metrics.failedChecks} failed).`}
            </p>
          </div>
          <div className="mt-5 border-t border-[#232B36] pt-3">
            <p className="text-[11px] leading-relaxed text-[#64748B]">
              <strong className="font-medium text-[#8B949E]">Formula:</strong>{' '}
              (Successful ÷ Total checks) × 100. Represents observed check success rate,
              including historical checks from paused monitors.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-[#232B36] bg-[#11161D] p-5 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#E6EDF3]">
                Response Latency Trend
              </h2>
              <p className="text-xs text-[#64748B]">
                Bucketed average latency across successful checks ({formatRangeLabel(range)})
              </p>
            </div>
            <Activity className="h-4 w-4 text-sky-400" />
          </div>
          <DashboardTrendChart data={stats.latencyTrend} range={range} />
        </div>
      </div>

      {/* Monitors Summary & Recent Incidents */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-[#232B36] bg-[#11161D] lg:col-span-2">
          <div className="flex items-center justify-between border-b border-[#232B36] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[#E6EDF3]">Monitor Health</h2>
            <Link
              to="/monitors"
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 transition hover:text-emerald-300"
            >
              View all
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {monitorsQuery.isLoading ? (
            <div className="p-5">
              <LoadingState label="Loading monitor health..." />
            </div>
          ) : monitorsQuery.isError ? (
            <div className="p-5">
              <ErrorState
                title="Unable to load monitors"
                message={getErrorMessage(monitorsQuery.error)}
                onRetry={() => void monitorsQuery.refetch()}
              />
            </div>
          ) : monitors.length === 0 ? (
            <div className="p-5">
              <EmptyState
                icon={<Radio className="h-5 w-5" />}
                title="No monitors configured yet"
                description="Register your first HTTP or HTTPS endpoint to start tracking uptime, response latency, and incidents."
                action={
                  <Link
                    to="/monitors/new"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-500"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Monitor
                  </Link>
                }
              />
            </div>
          ) : (
            <div className="divide-y divide-[#232B36]">
              {monitors.slice(0, 6).map((monitor) => (
                <Link
                  key={monitor.id}
                  to={`/monitors/${monitor.id}`}
                  className="flex flex-col gap-2 px-5 py-3.5 transition hover:bg-[#161C24]/70 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2.5">
                      <StatusBadge status={monitor.currentStatus} compact />
                      <span className="truncate text-sm font-medium text-[#E6EDF3]">
                        {monitor.name}
                      </span>
                    </div>
                    <p className="mt-1 truncate font-mono text-xs text-[#64748B]">
                      {monitor.url}
                    </p>
                  </div>
                  <div className="flex items-center gap-5 text-xs tabular-nums sm:shrink-0">
                    <div className="text-right">
                      <span className="block font-mono font-medium text-[#E6EDF3]">
                        {formatLatency(monitor.latestResponseTimeMs)}
                      </span>
                      <span className="text-[11px] text-[#64748B]">latency</span>
                    </div>
                    <div className="w-16 text-right">
                      <span className="block font-mono font-medium text-emerald-400">
                        {formatUptime(monitor.uptimePercentage)}
                      </span>
                      <span className="text-[11px] text-[#64748B]">uptime</span>
                    </div>
                    <div className="hidden w-20 text-right sm:block">
                      <span className="block text-[#8B949E]">
                        {formatRelativeTime(monitor.lastCheckedAt)}
                      </span>
                      <span className="text-[11px] text-[#64748B]">checked</span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[#232B36] bg-[#11161D]">
          <div className="flex items-center justify-between border-b border-[#232B36] px-5 py-3.5">
            <h2 className="text-sm font-semibold text-[#E6EDF3]">Recent Incidents</h2>
            <Link
              to="/incidents"
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 transition hover:text-emerald-300"
            >
              View all
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {stats.recentIncidents.length === 0 ? (
            <div className="flex min-h-[200px] flex-col items-center justify-center px-5 py-8 text-center">
              <CheckCircle2 className="mb-2 h-6 w-6 text-emerald-500/70" />
              <p className="text-xs font-medium text-[#E6EDF3]">No incidents recorded</p>
              <p className="mt-1 text-[11px] text-[#64748B]">
                Downtime events will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#232B36]">
              {stats.recentIncidents.map((incident) => (
                <Link
                  key={incident.id}
                  to={`/monitors/${incident.monitorId}`}
                  className="block px-5 py-3.5 transition hover:bg-[#161C24]/70"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium text-[#E6EDF3]">
                      {incident.monitorName}
                    </span>
                    <StatusBadge status={incident.status} compact />
                  </div>
                  <p className="mt-1 line-clamp-1 text-xs text-[#8B949E]">
                    {incident.reason}
                  </p>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#64748B] tabular-nums">
                    <span>{formatRelativeTime(incident.startedAt)}</span>
                    <span>
                      {incident.status === 'OPEN'
                        ? `Ongoing (${formatOngoingDuration(incident.startedAt)})`
                        : formatDuration(incident.durationMs)}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Monitoring Activity */}
      <div className="rounded-xl border border-[#232B36] bg-[#11161D]">
        <div className="flex items-center justify-between border-b border-[#232B36] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[#E6EDF3]">Recent Check Activity</h2>
          <span className="text-xs text-[#64748B]">Latest 10 completed checks</span>
        </div>

        {stats.recentActivity.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-[#64748B]">
            No health checks have completed yet. Create a monitor or trigger a manual check.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#232B36] bg-[#0E1319] text-[11px] font-medium tracking-wider text-[#64748B] uppercase">
                <tr>
                  <th className="px-5 py-2.5">Monitor</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">HTTP</th>
                  <th className="px-4 py-2.5">Latency</th>
                  <th className="px-4 py-2.5">Source</th>
                  <th className="px-4 py-2.5">Details</th>
                  <th className="px-5 py-2.5 text-right">Checked</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#232B36] tabular-nums">
                {stats.recentActivity.map((item) => (
                  <tr key={item.id} className="hover:bg-[#161C24]/50">
                    <td className="px-5 py-2.5 font-medium text-[#E6EDF3]">
                      <Link
                        to={`/monitors/${item.monitorId}`}
                        className="hover:text-emerald-400"
                      >
                        {item.monitorName}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={item.status} compact />
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#8B949E]">
                      {item.statusCode ?? '—'}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#E6EDF3]">
                      {formatLatency(item.responseTimeMs)}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="rounded border border-[#232B36] bg-[#161C24] px-1.5 py-0.5 font-mono text-[10px] text-[#8B949E]">
                        {item.source}
                      </span>
                    </td>
                    <td className="max-w-xs truncate px-4 py-2.5 text-[#8B949E]">
                      {item.status === 'UP'
                        ? 'Healthy response'
                        : item.errorMessage || formatFailureCategory(item.failureCategory)}
                    </td>
                    <td className="px-5 py-2.5 text-right text-[#64748B]">
                      {formatRelativeTime(item.checkedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
