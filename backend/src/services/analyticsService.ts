import mongoose from 'mongoose';
import { CheckResultModel } from '../models/CheckResult';
import { MonitorModel } from '../models/Monitor';
import { resolveTimeRange, roundToTwoDecimals, TimeRangeKey } from '../utils/timeRange';
import { getRecentIncidents, IncidentDto } from './incidentService';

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
  status: 'UP' | 'DOWN';
  statusCode: number | null;
  failureCategory: string | null;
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
  status: 'UP' | 'DOWN';
  statusCode: number | null;
  responseTimeMs: number;
  failureCategory: string | null;
  errorMessage: string | null;
  source: 'AUTO' | 'MANUAL';
  checkedAt: string;
}

export interface DashboardStatsDto {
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
  recentIncidents: IncidentDto[];
  recentActivity: RecentActivityItem[];
}

interface AggregateStatsRow {
  totalChecks: number;
  successfulChecks: number;
  failedChecks: number;
  avgResponseTimeMs: number | null;
  minResponseTimeMs: number | null;
  maxResponseTimeMs: number | null;
  lastCheckedAt: Date | null;
}

export async function getMonitorMetrics(
  monitorId: mongoose.Types.ObjectId,
  range: TimeRangeKey,
): Promise<MonitorMetrics> {
  const { since } = resolveTimeRange(range);

  const [row] = await CheckResultModel.aggregate<AggregateStatsRow>([
    { $match: { monitorId, checkedAt: { $gte: since } } },
    {
      $group: {
        _id: null,
        totalChecks: { $sum: 1 },
        successfulChecks: { $sum: { $cond: [{ $eq: ['$status', 'UP'] }, 1, 0] } },
        failedChecks: { $sum: { $cond: [{ $eq: ['$status', 'DOWN'] }, 1, 0] } },
        avgResponseTimeMs: {
          $avg: { $cond: [{ $eq: ['$status', 'UP'] }, '$responseTimeMs', null] },
        },
        minResponseTimeMs: {
          $min: { $cond: [{ $eq: ['$status', 'UP'] }, '$responseTimeMs', null] },
        },
        maxResponseTimeMs: {
          $max: { $cond: [{ $eq: ['$status', 'UP'] }, '$responseTimeMs', null] },
        },
        lastCheckedAt: { $max: '$checkedAt' },
      },
    },
  ]);

  if (!row || row.totalChecks === 0) {
    return {
      range,
      totalChecks: 0,
      successfulChecks: 0,
      failedChecks: 0,
      uptimePercentage: null,
      avgResponseTimeMs: null,
      minResponseTimeMs: null,
      maxResponseTimeMs: null,
      lastCheckedAt: null,
    };
  }

  return {
    range,
    totalChecks: row.totalChecks,
    successfulChecks: row.successfulChecks,
    failedChecks: row.failedChecks,
    uptimePercentage: roundToTwoDecimals((row.successfulChecks / row.totalChecks) * 100),
    avgResponseTimeMs:
      row.avgResponseTimeMs !== null ? roundToTwoDecimals(row.avgResponseTimeMs) : null,
    minResponseTimeMs:
      row.minResponseTimeMs !== null ? roundToTwoDecimals(row.minResponseTimeMs) : null,
    maxResponseTimeMs:
      row.maxResponseTimeMs !== null ? roundToTwoDecimals(row.maxResponseTimeMs) : null,
    lastCheckedAt: row.lastCheckedAt ? row.lastCheckedAt.toISOString() : null,
  };
}

export async function getUptimeByMonitorIds(
  monitorIds: mongoose.Types.ObjectId[],
  range: TimeRangeKey,
): Promise<Map<string, { uptimePercentage: number | null; totalChecks: number }>> {
  const resultMap = new Map<string, { uptimePercentage: number | null; totalChecks: number }>();
  if (monitorIds.length === 0) {
    return resultMap;
  }

  const { since } = resolveTimeRange(range);
  const rows = await CheckResultModel.aggregate<{
    _id: mongoose.Types.ObjectId;
    totalChecks: number;
    successfulChecks: number;
  }>([
    { $match: { monitorId: { $in: monitorIds }, checkedAt: { $gte: since } } },
    {
      $group: {
        _id: '$monitorId',
        totalChecks: { $sum: 1 },
        successfulChecks: { $sum: { $cond: [{ $eq: ['$status', 'UP'] }, 1, 0] } },
      },
    },
  ]);

  for (const row of rows) {
    resultMap.set(row._id.toString(), {
      totalChecks: row.totalChecks,
      uptimePercentage:
        row.totalChecks > 0
          ? roundToTwoDecimals((row.successfulChecks / row.totalChecks) * 100)
          : null,
    });
  }

  return resultMap;
}

export async function getMonitorLatencySeries(
  monitorId: mongoose.Types.ObjectId,
  range: TimeRangeKey,
  maxPoints = 60,
): Promise<LatencyPoint[]> {
  const { since } = resolveTimeRange(range);
  const docs = await CheckResultModel.find({
    monitorId,
    checkedAt: { $gte: since },
  })
    .sort({ checkedAt: -1 })
    .limit(maxPoints)
    .select('checkedAt responseTimeMs status statusCode failureCategory')
    .lean();

  return docs.reverse().map((doc) => ({
    checkedAt: doc.checkedAt.toISOString(),
    // Failed checks are not plotted as 0 ms successful responses
    responseTimeMs: doc.status === 'UP' ? doc.responseTimeMs : null,
    status: doc.status,
    statusCode: doc.statusCode,
    failureCategory: doc.failureCategory,
  }));
}

function getBucketSizeMs(range: TimeRangeKey): number {
  switch (range) {
    case '1h':
      return 5 * 60 * 1000; // 12 buckets
    case '24h':
      return 60 * 60 * 1000; // 24 buckets
    case '7d':
      return 6 * 60 * 60 * 1000; // 28 buckets
  }
}

export async function getDashboardStats(range: TimeRangeKey): Promise<DashboardStatsDto> {
  const { since, until } = resolveTimeRange(range);
  const bucketMs = getBucketSizeMs(range);

  const [statusCounts, aggregateStats, bucketRows, recentIncidents, recentChecks] =
    await Promise.all([
      MonitorModel.aggregate<{ _id: string; count: number }>([
        { $group: { _id: '$currentStatus', count: { $sum: 1 } } },
      ]),
      CheckResultModel.aggregate<AggregateStatsRow>([
        { $match: { checkedAt: { $gte: since } } },
        {
          $group: {
            _id: null,
            totalChecks: { $sum: 1 },
            successfulChecks: { $sum: { $cond: [{ $eq: ['$status', 'UP'] }, 1, 0] } },
            failedChecks: { $sum: { $cond: [{ $eq: ['$status', 'DOWN'] }, 1, 0] } },
            avgResponseTimeMs: {
              $avg: { $cond: [{ $eq: ['$status', 'UP'] }, '$responseTimeMs', null] },
            },
          },
        },
      ]),
      CheckResultModel.aggregate<{
        _id: number;
        totalChecks: number;
        successfulChecks: number;
        failedChecks: number;
        avgResponseTimeMs: number | null;
      }>([
        { $match: { checkedAt: { $gte: since } } },
        {
          $group: {
            _id: {
              $subtract: [
                { $toLong: '$checkedAt' },
                { $mod: [{ $toLong: '$checkedAt' }, bucketMs] },
              ],
            },
            totalChecks: { $sum: 1 },
            successfulChecks: { $sum: { $cond: [{ $eq: ['$status', 'UP'] }, 1, 0] } },
            failedChecks: { $sum: { $cond: [{ $eq: ['$status', 'DOWN'] }, 1, 0] } },
            avgResponseTimeMs: {
              $avg: { $cond: [{ $eq: ['$status', 'UP'] }, '$responseTimeMs', null] },
            },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      getRecentIncidents(6),
      CheckResultModel.find()
        .sort({ checkedAt: -1 })
        .limit(10)
        .populate<{ monitorId: { _id: mongoose.Types.ObjectId; name: string } }>({
          path: 'monitorId',
          select: 'name',
        })
        .lean(),
    ]);

  const counts = { total: 0, up: 0, down: 0, paused: 0, pending: 0, unknown: 0 };
  for (const row of statusCounts) {
    counts.total += row.count;
    switch (row._id) {
      case 'UP':
        counts.up = row.count;
        break;
      case 'DOWN':
        counts.down = row.count;
        break;
      case 'PAUSED':
        counts.paused = row.count;
        break;
      case 'PENDING':
        counts.pending = row.count;
        break;
      case 'UNKNOWN':
        counts.unknown = row.count;
        break;
    }
  }

  const agg = aggregateStats[0];
  const totalChecks = agg?.totalChecks ?? 0;
  const successfulChecks = agg?.successfulChecks ?? 0;
  const failedChecks = agg?.failedChecks ?? 0;

  const latencyTrend: TrendBucket[] = bucketRows.map((row) => ({
    timestamp: new Date(row._id).toISOString(),
    avgResponseTimeMs:
      row.avgResponseTimeMs !== null ? roundToTwoDecimals(row.avgResponseTimeMs) : null,
    uptimePercentage:
      row.totalChecks > 0
        ? roundToTwoDecimals((row.successfulChecks / row.totalChecks) * 100)
        : null,
    totalChecks: row.totalChecks,
    failedChecks: row.failedChecks,
  }));

  const recentActivity: RecentActivityItem[] = recentChecks.map((check) => {
    const ref = check.monitorId as
      | { _id: mongoose.Types.ObjectId; name: string }
      | mongoose.Types.ObjectId
      | null;
    const isPopulated = ref !== null && typeof ref === 'object' && 'name' in ref;
    return {
      id: check._id.toString(),
      monitorId: isPopulated ? ref._id.toString() : ref ? ref.toString() : '',
      monitorName: isPopulated ? ref.name : 'Deleted Monitor',
      status: check.status,
      statusCode: check.statusCode,
      responseTimeMs: check.responseTimeMs,
      failureCategory: check.failureCategory,
      errorMessage: check.errorMessage,
      source: check.source,
      checkedAt: check.checkedAt.toISOString(),
    };
  });

  return {
    range,
    since: since.toISOString(),
    until: until.toISOString(),
    uptimeFormula: 'Observed success rate = (successful checks / total completed checks) × 100',
    counts,
    metrics: {
      totalChecks,
      successfulChecks,
      failedChecks,
      uptimePercentage:
        totalChecks > 0 ? roundToTwoDecimals((successfulChecks / totalChecks) * 100) : null,
      avgResponseTimeMs:
        agg && agg.avgResponseTimeMs !== null
          ? roundToTwoDecimals(agg.avgResponseTimeMs)
          : null,
    },
    latencyTrend,
    recentIncidents,
    recentActivity,
  };
}
