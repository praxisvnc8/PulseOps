import { useState } from 'react';
import { CheckCircle2, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingState } from '../components/FeedbackStates';
import { PaginationControls } from '../components/PaginationControls';
import { StatusBadge } from '../components/StatusBadge';
import { useIncidentsQuery, useMonitorsQuery } from '../hooks/usePulseOps';
import { getErrorMessage } from '../services/apiClient';
import type { IncidentStatus } from '../types/api';
import {
  cn,
  formatDateTime,
  formatDuration,
  formatOngoingDuration,
} from '../utils/format';

const STATUS_TABS: ReadonlyArray<{ value: IncidentStatus | 'ALL'; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'OPEN', label: 'Open' },
  { value: 'RESOLVED', label: 'Resolved' },
];

export function IncidentsPage() {
  const [statusFilter, setStatusFilter] = useState<IncidentStatus | 'ALL'>('ALL');
  const [monitorIdFilter, setMonitorIdFilter] = useState<string>('');
  const [page, setPage] = useState(1);

  const monitorsQuery = useMonitorsQuery({ sortBy: 'name', sortOrder: 'asc' });
  const incidentsQuery = useIncidentsQuery({
    page,
    limit: 20,
    status: statusFilter === 'ALL' ? undefined : statusFilter,
    monitorId: monitorIdFilter || undefined,
  });

  const handleStatusChange = (value: IncidentStatus | 'ALL') => {
    setStatusFilter(value);
    setPage(1);
  };

  const handleMonitorChange = (value: string) => {
    setMonitorIdFilter(value);
    setPage(1);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#E6EDF3]">Incidents</h1>
          <p className="mt-0.5 text-sm text-[#8B949E]">
            Automatically detected service outages and recovery durations
          </p>
        </div>
        <button
          type="button"
          onClick={() => void incidentsQuery.refetch()}
          className="inline-flex items-center gap-1.5 self-start rounded-lg border border-[#232B36] bg-[#11161D] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] transition hover:border-[#303A48] hover:bg-[#161C24]"
        >
          <RefreshCw
            className={cn('h-3.5 w-3.5', incidentsQuery.isFetching && 'animate-spin')}
          />
          Refresh
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#232B36] bg-[#11161D] p-4">
        <div className="flex items-center gap-1 rounded-lg border border-[#232B36] bg-[#0E1319] p-0.5">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => handleStatusChange(tab.value)}
                className={cn(
                  'rounded-md px-3 py-1 text-xs font-medium transition',
                  active
                    ? 'bg-[#1F2733] text-[#E6EDF3]'
                    : 'text-[#8B949E] hover:text-[#E6EDF3]',
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <select
          value={monitorIdFilter}
          onChange={(e) => handleMonitorChange(e.target.value)}
          aria-label="Filter incidents by monitor"
          className="rounded-lg border border-[#232B36] bg-[#161C24] px-3 py-1.5 text-xs text-[#E6EDF3] outline-none focus:border-emerald-500/50"
        >
          <option value="">All monitors</option>
          {(monitorsQuery.data ?? []).map((monitor) => (
            <option key={monitor.id} value={monitor.id}>
              {monitor.name}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      {incidentsQuery.isLoading ? (
        <LoadingState label="Loading incidents..." />
      ) : incidentsQuery.isError ? (
        <ErrorState
          title="Unable to load incidents"
          message={getErrorMessage(incidentsQuery.error)}
          onRetry={() => void incidentsQuery.refetch()}
        />
      ) : (incidentsQuery.data?.items.length ?? 0) === 0 ? (
        <EmptyState
          icon={<CheckCircle2 className="h-5 w-5 text-emerald-400" />}
          title="No incidents found"
          description={
            statusFilter !== 'ALL' || monitorIdFilter
              ? 'No incidents match the selected filters.'
              : 'All monitored services are healthy with no recorded downtime incidents.'
          }
          action={
            statusFilter !== 'ALL' || monitorIdFilter ? (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('ALL');
                  setMonitorIdFilter('');
                  setPage(1);
                }}
                className="rounded-lg border border-[#232B36] bg-[#161C24] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] hover:bg-[#1C242E]"
              >
                Clear filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#232B36] bg-[#11161D]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#232B36] bg-[#0E1319] text-[11px] font-medium tracking-wider text-[#64748B] uppercase">
                <tr>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-4 py-3">Monitor</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Started</th>
                  <th className="px-4 py-3">Resolved</th>
                  <th className="px-5 py-3 text-right">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#232B36] tabular-nums">
                {incidentsQuery.data?.items.map((incident) => (
                  <tr key={incident.id} className="hover:bg-[#161C24]/50">
                    <td className="px-5 py-3.5">
                      <StatusBadge status={incident.status} compact />
                    </td>
                    <td className="px-4 py-3.5">
                      <Link
                        to={`/monitors/${incident.monitorId}`}
                        className="font-medium text-[#E6EDF3] hover:text-emerald-400"
                      >
                        {incident.monitorName}
                      </Link>
                      {incident.monitorUrl && (
                        <p className="mt-0.5 max-w-xs truncate font-mono text-[11px] text-[#64748B]">
                          {incident.monitorUrl}
                        </p>
                      )}
                    </td>
                    <td className="max-w-sm px-4 py-3.5 text-[#8B949E]">{incident.reason}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-[#8B949E]">
                      {formatDateTime(incident.startedAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-[#8B949E]">
                      {incident.resolvedAt ? formatDateTime(incident.resolvedAt) : '—'}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-right font-mono text-[#E6EDF3]">
                      {incident.status === 'OPEN'
                        ? `Ongoing (${formatOngoingDuration(incident.startedAt)})`
                        : formatDuration(incident.durationMs)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {incidentsQuery.data?.meta && (
            <PaginationControls meta={incidentsQuery.data.meta} onPageChange={setPage} />
          )}
        </div>
      )}
    </div>
  );
}
