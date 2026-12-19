import mongoose from 'mongoose';
import { CheckResultModel, FailureCategory } from '../models/CheckResult';
import { IMonitor, MonitorDocument, MonitorModel, MonitorStatus } from '../models/Monitor';
import type { PaginationMeta } from '../utils/apiResponse';
import { AppError } from '../utils/appError';
import type { TimeRangeKey } from '../utils/timeRange';
import type {
  CreateMonitorInput,
  ListMonitorsQuery,
  UpdateMonitorInput,
} from '../validators/monitorValidators';
import {
  getMonitorLatencySeries,
  getMonitorMetrics,
  getUptimeByMonitorIds,
  LatencyPoint,
  MonitorMetrics,
} from './analyticsService';
import { deleteIncidentsForMonitor, IncidentDto, listIncidents } from './incidentService';

export interface MonitorDto {
  id: string;
  name: string;
  url: string;
  description: string;
  method: 'GET' | 'HEAD';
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

export interface CheckResultDto {
  id: string;
  monitorId: string;
  status: 'UP' | 'DOWN';
  statusCode: number | null;
  responseTimeMs: number;
  failureCategory: FailureCategory | null;
  errorMessage: string | null;
  source: 'AUTO' | 'MANUAL';
  checkedAt: string;
}

export interface MonitorDetailDto {
  monitor: MonitorDto;
  metrics: MonitorMetrics;
  latencySeries: LatencyPoint[];
  recentIncidents: IncidentDto[];
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function serializeMonitor(
  doc: IMonitor & { _id: mongoose.Types.ObjectId },
  uptime?: { uptimePercentage: number | null; totalChecks: number },
): MonitorDto {
  const now = Date.now();
  return {
    id: doc._id.toString(),
    name: doc.name,
    url: doc.url,
    description: doc.description,
    method: doc.method,
    intervalSeconds: doc.intervalSeconds,
    timeoutMs: doc.timeoutMs,
    expectedStatusMin: doc.expectedStatusMin,
    expectedStatusMax: doc.expectedStatusMax,
    enabled: doc.enabled,
    currentStatus: doc.currentStatus,
    lastCheckedAt: doc.lastCheckedAt ? doc.lastCheckedAt.toISOString() : null,
    nextCheckAt: doc.nextCheckAt ? doc.nextCheckAt.toISOString() : null,
    latestResponseTimeMs: doc.latestResponseTimeMs,
    latestStatusCode: doc.latestStatusCode,
    checkInProgress: Boolean(doc.lockUntil && doc.lockUntil.getTime() > now),
    ...(uptime !== undefined
      ? { uptimePercentage: uptime.uptimePercentage, totalChecksInRange: uptime.totalChecks }
      : {}),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export async function createMonitor(input: CreateMonitorInput): Promise<MonitorDto> {
  const enabled = input.enabled ?? true;
  const monitor = await MonitorModel.create({
    name: input.name,
    url: input.url,
    description: input.description ?? '',
    method: input.method,
    intervalSeconds: input.intervalSeconds,
    timeoutMs: input.timeoutMs,
    expectedStatusMin: input.expectedStatusMin,
    expectedStatusMax: input.expectedStatusMax,
    enabled,
    currentStatus: enabled ? 'PENDING' : 'PAUSED',
    nextCheckAt: enabled ? new Date() : null,
    configVersion: 1,
    lockUntil: null,
  });

  return serializeMonitor(monitor);
}

export async function listMonitors(query: ListMonitorsQuery): Promise<MonitorDto[]> {
  const filter: mongoose.FilterQuery<MonitorDocument> = {};
  if (query.status) {
    filter.currentStatus = query.status;
  }
  if (query.search) {
    const safePattern = escapeRegex(query.search);
    filter.$or = [
      { name: { $regex: safePattern, $options: 'i' } },
      { url: { $regex: safePattern, $options: 'i' } },
    ];
  }

  const sortDirection = query.sortOrder === 'asc' ? 1 : -1;
  let sortSpec: Record<string, 1 | -1>;
  switch (query.sortBy) {
    case 'name':
      sortSpec = { name: sortDirection };
      break;
    case 'status':
      sortSpec = { currentStatus: sortDirection, name: 1 };
      break;
    case 'responseTime':
      sortSpec = { latestResponseTimeMs: sortDirection, name: 1 };
      break;
    case 'lastCheckedAt':
      sortSpec = { lastCheckedAt: sortDirection };
      break;
    default:
      sortSpec = { createdAt: sortDirection };
  }

  const docs = await MonitorModel.find(filter).sort(sortSpec).lean<MonitorDocument[]>();
  const ids = docs.map((d) => d._id);
  const uptimeMap = await getUptimeByMonitorIds(ids, query.range);

  return docs.map((doc) => {
    const uptime = uptimeMap.get(doc._id.toString()) ?? {
      uptimePercentage: null,
      totalChecks: 0,
    };
    return serializeMonitor(doc, uptime);
  });
}

export async function getMonitorById(
  id: string,
  range: TimeRangeKey,
): Promise<MonitorDetailDto> {
  const doc = await MonitorModel.findById(id).lean<MonitorDocument>();
  if (!doc) {
    throw new AppError(404, 'MONITOR_NOT_FOUND', 'Monitor not found');
  }

  const [metrics, latencySeries, incidents] = await Promise.all([
    getMonitorMetrics(doc._id, range),
    getMonitorLatencySeries(doc._id, range, 60),
    listIncidents({ page: 1, limit: 10, monitorId: id }),
  ]);

  return {
    monitor: serializeMonitor(doc, {
      uptimePercentage: metrics.uptimePercentage,
      totalChecks: metrics.totalChecks,
    }),
    metrics,
    latencySeries,
    recentIncidents: incidents.items,
  };
}

export async function updateMonitor(
  id: string,
  input: UpdateMonitorInput,
): Promise<{ monitor: MonitorDto; historyReset: boolean }> {
  const existing = await MonitorModel.findById(id);
  if (!existing) {
    throw new AppError(404, 'MONITOR_NOT_FOUND', 'Monitor not found');
  }

  const nextIntervalSeconds = input.intervalSeconds ?? existing.intervalSeconds;
  const nextTimeoutMs = input.timeoutMs ?? existing.timeoutMs;
  const nextExpectedMin = input.expectedStatusMin ?? existing.expectedStatusMin;
  const nextExpectedMax = input.expectedStatusMax ?? existing.expectedStatusMax;

  if (nextTimeoutMs >= nextIntervalSeconds * 1000) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Request validation failed', [
      {
        location: 'body',
        field: 'timeoutMs',
        message: 'Request timeout must be strictly shorter than the check interval',
      },
    ]);
  }

  if (nextExpectedMax < nextExpectedMin) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Request validation failed', [
      {
        location: 'body',
        field: 'expectedStatusMax',
        message: 'Maximum expected status must be greater than or equal to minimum expected status',
      },
    ]);
  }

  const urlChanged = input.url !== undefined && input.url !== existing.url;
  const methodChanged = input.method !== undefined && input.method !== existing.method;
  const targetChanged = urlChanged || methodChanged;

  if (targetChanged && input.confirmReset !== true) {
    throw new AppError(
      409,
      'TARGET_CHANGE_CONFIRMATION_REQUIRED',
      'Changing the endpoint URL or HTTP method resets monitoring history and incident state. Pass confirmReset: true to confirm.',
    );
  }

  const nextEnabled = input.enabled ?? existing.enabled;
  const enabledChanged = input.enabled !== undefined && input.enabled !== existing.enabled;

  const setFields: mongoose.UpdateQuery<MonitorDocument>['$set'] = {};
  if (input.name !== undefined) setFields.name = input.name;
  if (input.url !== undefined) setFields.url = input.url;
  if (input.description !== undefined) setFields.description = input.description;
  if (input.method !== undefined) setFields.method = input.method;
  if (input.intervalSeconds !== undefined) setFields.intervalSeconds = input.intervalSeconds;
  if (input.timeoutMs !== undefined) setFields.timeoutMs = input.timeoutMs;
  if (input.expectedStatusMin !== undefined) setFields.expectedStatusMin = input.expectedStatusMin;
  if (input.expectedStatusMax !== undefined) setFields.expectedStatusMax = input.expectedStatusMax;
  if (input.enabled !== undefined) setFields.enabled = input.enabled;

  const shouldBumpVersion =
    targetChanged ||
    enabledChanged ||
    input.intervalSeconds !== undefined ||
    input.timeoutMs !== undefined ||
    input.expectedStatusMin !== undefined ||
    input.expectedStatusMax !== undefined;

  if (targetChanged) {
    setFields.currentStatus = nextEnabled ? 'PENDING' : 'PAUSED';
    setFields.lastCheckedAt = null;
    setFields.latestResponseTimeMs = null;
    setFields.latestStatusCode = null;
    setFields.nextCheckAt = nextEnabled ? new Date() : null;
    setFields.lockUntil = null;
  } else if (enabledChanged) {
    if (nextEnabled) {
      setFields.currentStatus = 'PENDING';
      setFields.nextCheckAt = new Date();
    } else {
      setFields.currentStatus = 'PAUSED';
      setFields.nextCheckAt = null;
      setFields.lockUntil = null;
    }
  } else if (input.intervalSeconds !== undefined && nextEnabled && existing.lastCheckedAt) {
    setFields.nextCheckAt = new Date(
      Math.max(Date.now(), existing.lastCheckedAt.getTime() + nextIntervalSeconds * 1000),
    );
  }

  const updateOp: mongoose.UpdateQuery<MonitorDocument> = {
    $set: setFields,
    ...(shouldBumpVersion ? { $inc: { configVersion: 1 } } : {}),
  };

  const previousSnapshot = {
    name: existing.name,
    url: existing.url,
    description: existing.description,
    method: existing.method,
    intervalSeconds: existing.intervalSeconds,
    timeoutMs: existing.timeoutMs,
    expectedStatusMin: existing.expectedStatusMin,
    expectedStatusMax: existing.expectedStatusMax,
    enabled: existing.enabled,
    currentStatus: existing.currentStatus,
    lastCheckedAt: existing.lastCheckedAt,
    nextCheckAt: existing.nextCheckAt,
    latestResponseTimeMs: existing.latestResponseTimeMs,
    latestStatusCode: existing.latestStatusCode,
    configVersion: existing.configVersion,
    lockUntil: existing.lockUntil,
  };

  const updated = await MonitorModel.findByIdAndUpdate(id, updateOp, {
    new: true,
    runValidators: true,
  });

  if (!updated) {
    throw new AppError(404, 'MONITOR_NOT_FOUND', 'Monitor not found');
  }

  if (targetChanged) {
    // Standalone MongoDB does not support multi-document transactions. Delete
    // sequentially so a failure in check deletion never wipes incidents, and
    // restore the previous monitor snapshot if deletion throws. True ACID
    // rollback across all three collections requires a MongoDB replica set.
    try {
      await CheckResultModel.deleteMany({ monitorId: updated._id });
      await deleteIncidentsForMonitor(updated._id);
    } catch (err) {
      await MonitorModel.updateOne({ _id: updated._id }, { $set: previousSnapshot }).catch(
        () => undefined,
      );
      throw err;
    }
  }

  return {
    monitor: serializeMonitor(updated),
    historyReset: targetChanged,
  };
}

export async function deleteMonitor(id: string): Promise<void> {
  const deleted = await MonitorModel.findByIdAndDelete(id);
  if (!deleted) {
    throw new AppError(404, 'MONITOR_NOT_FOUND', 'Monitor not found');
  }

  await Promise.all([
    CheckResultModel.deleteMany({ monitorId: deleted._id }),
    deleteIncidentsForMonitor(deleted._id),
  ]);
}

export async function pauseMonitor(id: string): Promise<MonitorDto> {
  const updated = await MonitorModel.findByIdAndUpdate(
    id,
    {
      $set: {
        enabled: false,
        currentStatus: 'PAUSED',
        nextCheckAt: null,
        lockUntil: null,
      },
      $inc: { configVersion: 1 },
    },
    { new: true },
  );

  if (!updated) {
    throw new AppError(404, 'MONITOR_NOT_FOUND', 'Monitor not found');
  }

  return serializeMonitor(updated);
}

export async function resumeMonitor(id: string): Promise<MonitorDto> {
  const updated = await MonitorModel.findByIdAndUpdate(
    id,
    {
      $set: {
        enabled: true,
        currentStatus: 'PENDING',
        nextCheckAt: new Date(),
        lockUntil: null,
      },
      $inc: { configVersion: 1 },
    },
    { new: true },
  );

  if (!updated) {
    throw new AppError(404, 'MONITOR_NOT_FOUND', 'Monitor not found');
  }

  return serializeMonitor(updated);
}

export async function getMonitorChecks(
  monitorId: string,
  params: { page: number; limit: number },
): Promise<{ items: CheckResultDto[]; meta: PaginationMeta }> {
  const exists = await MonitorModel.exists({ _id: monitorId });
  if (!exists) {
    throw new AppError(404, 'MONITOR_NOT_FOUND', 'Monitor not found');
  }

  const objectId = new mongoose.Types.ObjectId(monitorId);
  const skip = (params.page - 1) * params.limit;

  const [docs, total] = await Promise.all([
    CheckResultModel.find({ monitorId: objectId })
      .sort({ checkedAt: -1 })
      .skip(skip)
      .limit(params.limit)
      .lean(),
    CheckResultModel.countDocuments({ monitorId: objectId }),
  ]);

  return {
    items: docs.map((doc) => ({
      id: doc._id.toString(),
      monitorId: doc.monitorId.toString(),
      status: doc.status,
      statusCode: doc.statusCode,
      responseTimeMs: doc.responseTimeMs,
      failureCategory: doc.failureCategory,
      errorMessage: doc.errorMessage,
      source: doc.source,
      checkedAt: doc.checkedAt.toISOString(),
    })),
    meta: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / params.limit),
    },
  };
}
