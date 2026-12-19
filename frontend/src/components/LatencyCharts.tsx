import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { LatencyPoint, TimeRangeKey, TrendBucket } from '../types/api';
import {
  cn,
  formatChartTime,
  formatDateTime,
  formatFailureCategory,
  formatLatency,
  formatUptime,
} from '../utils/format';

interface DashboardTooltipPayloadItem {
  payload: TrendBucket & { label: string };
}

function DashboardTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: DashboardTooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }
  const item = payload[0]?.payload;
  if (!item) {
    return null;
  }
  return (
    <div className="rounded-lg border border-[#303A48] bg-[#11161D]/95 px-3 py-2 text-xs shadow-xl">
      <p className="mb-1.5 font-medium text-[#E6EDF3]">{formatDateTime(item.timestamp)}</p>
      <div className="space-y-1 tabular-nums">
        <p className="text-[#8B949E]">
          Avg Latency:{' '}
          <span className="font-mono text-sky-400">{formatLatency(item.avgResponseTimeMs)}</span>
        </p>
        <p className="text-[#8B949E]">
          Uptime:{' '}
          <span className="font-mono text-emerald-400">
            {formatUptime(item.uptimePercentage)}
          </span>
        </p>
        <p className="text-[#8B949E]">
          Checks: <span className="text-[#E6EDF3]">{item.totalChecks}</span>
          {item.failedChecks > 0 && (
            <span className="ml-1.5 text-rose-400">({item.failedChecks} failed)</span>
          )}
        </p>
      </div>
    </div>
  );
}

export function DashboardTrendChart({
  data,
  range,
}: {
  data: TrendBucket[];
  range: TimeRangeKey;
}) {
  if (data.length === 0) {
    return (
      <div className="flex h-[240px] items-center justify-center rounded-lg border border-dashed border-[#232B36] text-xs text-[#64748B]">
        No check data recorded in this time window yet.
      </div>
    );
  }

  const chartData = data.map((bucket) => ({
    ...bucket,
    label: formatChartTime(bucket.timestamp, range),
  }));

  return (
    <div className="h-[240px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chartData} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
          <defs>
            <linearGradient id="pulseLatencyGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#38BDF8" stopOpacity={0.28} />
              <stop offset="100%" stopColor="#38BDF8" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#1E2630" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="label"
            stroke="#64748B"
            tick={{ fontSize: 11, fill: '#64748B' }}
            tickLine={false}
            axisLine={false}
            minTickGap={24}
          />
          <YAxis
            stroke="#64748B"
            tick={{ fontSize: 11, fill: '#64748B' }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(val: number) => `${val}ms`}
          />
          <Tooltip content={<DashboardTooltip />} />
          <Area
            type="monotone"
            dataKey="avgResponseTimeMs"
            stroke="#38BDF8"
            strokeWidth={2}
            fill="url(#pulseLatencyGrad)"
            connectNulls={false}
            isAnimationActive={false}
            dot={{ r: 3, fill: '#38BDF8', strokeWidth: 0 }}
            activeDot={{ r: 4.5, fill: '#38BDF8', stroke: '#0B0F14', strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

interface MonitorTooltipPayloadItem {
  payload: LatencyPoint & { label: string };
}

function MonitorTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: MonitorTooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }
  const item = payload[0]?.payload;
  if (!item) {
    return null;
  }
  return (
    <div className="rounded-lg border border-[#303A48] bg-[#11161D]/95 px-3 py-2 text-xs shadow-xl">
      <p className="mb-1.5 font-medium text-[#E6EDF3]">{formatDateTime(item.checkedAt)}</p>
      <div className="space-y-1 tabular-nums">
        <p className="text-[#8B949E]">
          Outcome:{' '}
          <span className={item.status === 'UP' ? 'text-emerald-400' : 'text-rose-400'}>
            {item.status}
          </span>
        </p>
        <p className="text-[#8B949E]">
          HTTP Code:{' '}
          <span className="font-mono text-[#E6EDF3]">{item.statusCode ?? 'N/A'}</span>
        </p>
        {item.status === 'UP' ? (
          <p className="text-[#8B949E]">
            Latency:{' '}
            <span className="font-mono text-sky-400">{formatLatency(item.responseTimeMs)}</span>
          </p>
        ) : (
          <p className="text-rose-400">
            Failure: {formatFailureCategory(item.failureCategory)}
          </p>
        )}
      </div>
    </div>
  );
}

export function MonitorLatencyChart({
  data,
  range,
}: {
  data: LatencyPoint[];
  range: TimeRangeKey;
}) {
  if (data.length === 0) {
    return (
      <div className="flex h-[240px] items-center justify-center rounded-lg border border-dashed border-[#232B36] text-xs text-[#64748B]">
        No checks recorded for this monitor in the selected range.
      </div>
    );
  }

  const chartData = data.map((point) => ({
    ...point,
    label: formatChartTime(point.checkedAt, range),
  }));

  return (
    <div className="h-[240px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chartData} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
          <defs>
            <linearGradient id="monitorLatencyGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#10B981" stopOpacity={0.25} />
              <stop offset="100%" stopColor="#10B981" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#1E2630" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="label"
            stroke="#64748B"
            tick={{ fontSize: 11, fill: '#64748B' }}
            tickLine={false}
            axisLine={false}
            minTickGap={24}
          />
          <YAxis
            stroke="#64748B"
            tick={{ fontSize: 11, fill: '#64748B' }}
            tickLine={false}
            axisLine={false}
            tickFormatter={(val: number) => `${val}ms`}
          />
          <Tooltip content={<MonitorTooltip />} />
          <Area
            type="monotone"
            dataKey="responseTimeMs"
            stroke="#10B981"
            strokeWidth={2}
            fill="url(#monitorLatencyGrad)"
            connectNulls={false}
            isAnimationActive={false}
            dot={{ r: 3, fill: '#10B981', strokeWidth: 0 }}
            activeDot={{ r: 4.5, fill: '#10B981', stroke: '#0B0F14', strokeWidth: 2 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function AvailabilityStrip({ data }: { data: LatencyPoint[] }) {
  if (data.length === 0) {
    return (
      <div className="flex h-8 items-center justify-center rounded-lg border border-dashed border-[#232B36] text-xs text-[#64748B]">
        No availability history yet
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1 overflow-x-auto pb-1" aria-label="Recent check outcomes">
      {data.map((point) => {
        const label = `${formatDateTime(point.checkedAt)} — ${point.status}${
          point.statusCode ? ` (${point.statusCode})` : ''
        }${
          point.status === 'UP'
            ? ` · ${formatLatency(point.responseTimeMs)}`
            : point.failureCategory
              ? ` · ${formatFailureCategory(point.failureCategory)}`
              : ''
        }`;
        return (
          <div
            key={point.checkedAt + String(point.statusCode)}
            title={label}
            className={cn(
              'h-7 min-w-[6px] flex-1 rounded-[3px] transition-opacity hover:opacity-80',
              point.status === 'UP' ? 'bg-emerald-500/80' : 'bg-rose-500/85',
            )}
          />
        );
      })}
    </div>
  );
}
