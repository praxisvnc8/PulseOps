import { env } from '../config/env';
import { logger } from '../config/logger';
import { CheckResultModel, CheckSource } from '../models/CheckResult';
import { MonitorDocument, MonitorModel } from '../models/Monitor';
import { AppError } from '../utils/appError';
import { probeHttpEndpoint, ProbeResult } from './httpProbeService';
import { handleCheckIncidentTransition } from './incidentService';

export interface CheckExecutionOutcome {
  skipped: boolean;
  reason?: string;
  checkResult?: {
    id: string;
    monitorId: string;
    status: 'UP' | 'DOWN';
    statusCode: number | null;
    responseTimeMs: number;
    failureCategory: string | null;
    errorMessage: string | null;
    source: CheckSource;
    checkedAt: string;
  };
  monitorStatus?: string;
}

const activeChecks = new Set<Promise<unknown>>();
const ownedLocks = new Map<string, Date>();

function trackCheck<T>(promise: Promise<T>): Promise<T> {
  activeChecks.add(promise);
  const cleanup = () => {
    activeChecks.delete(promise);
  };
  promise.then(cleanup, cleanup);
  return promise;
}

export async function releaseAllOwnedLocks(): Promise<void> {
  if (ownedLocks.size === 0) {
    return;
  }
  const entries = [...ownedLocks.entries()];
  ownedLocks.clear();
  await Promise.allSettled(
    entries.map(([monitorId, lockUntil]) =>
      MonitorModel.updateOne({ _id: monitorId, lockUntil }, { $set: { lockUntil: null } }),
    ),
  );
}

export async function waitForActiveChecks(maxWaitMs = 5000): Promise<void> {
  if (activeChecks.size === 0) {
    return;
  }
  const timeout = new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, maxWaitMs);
    timer.unref();
  });
  await Promise.race([Promise.allSettled([...activeChecks]), timeout]);
}

function buildFailureReason(result: ProbeResult): string {
  if (result.errorMessage) {
    return result.errorMessage;
  }
  if (result.statusCode !== null) {
    return `Unexpected HTTP status ${result.statusCode}`;
  }
  return result.failureCategory ?? 'Endpoint check failed';
}

async function releaseLock(
  monitorId: MonitorDocument['_id'],
  lockUntil: Date,
): Promise<void> {
  const key = monitorId.toString();
  if (ownedLocks.get(key)?.getTime() === lockUntil.getTime()) {
    ownedLocks.delete(key);
  }
  await MonitorModel.updateOne(
    { _id: monitorId, lockUntil },
    { $set: { lockUntil: null } },
  );
}

/**
 * Acquires an atomic lease on a monitor, performs the HTTP probe, persists the
 * CheckResult, updates the monitor status (if configuration has not changed),
 * and evaluates incident creation/resolution.
 */
export function executeMonitorCheck(
  monitorId: string,
  source: CheckSource,
  probeOverride?: typeof probeHttpEndpoint,
): Promise<CheckExecutionOutcome> {
  const work = runMonitorCheck(monitorId, source, probeOverride ?? probeHttpEndpoint);
  return trackCheck(work);
}

async function runMonitorCheck(
  monitorId: string,
  source: CheckSource,
  probeFn: typeof probeHttpEndpoint,
): Promise<CheckExecutionOutcome> {
  const now = new Date();
  // Twice the max allowed request timeout (30s) to leave margin for DB persistence
  const leaseDurationMs = 60_000;
  const acquiredLockUntil = new Date(now.getTime() + leaseDurationMs);

  const lockedMonitor = await MonitorModel.findOneAndUpdate(
    {
      _id: monitorId,
      enabled: true,
      $or: [{ lockUntil: null }, { lockUntil: { $lt: now } }],
    },
    {
      $set: { lockUntil: acquiredLockUntil },
    },
    { new: true },
  );

  if (!lockedMonitor) {
    if (source === 'AUTO') {
      return { skipped: true, reason: 'Monitor is paused, deleted, or already checking' };
    }

    const existing = await MonitorModel.findById(monitorId).select('enabled lockUntil');
    if (!existing) {
      throw new AppError(404, 'MONITOR_NOT_FOUND', 'Monitor not found');
    }
    if (!existing.enabled) {
      throw new AppError(
        409,
        'MONITOR_PAUSED',
        'Cannot run a manual check while the monitor is paused',
      );
    }
    throw new AppError(
      409,
      'CHECK_IN_PROGRESS',
      'A health check is already running for this monitor',
    );
  }

  const capturedVersion = lockedMonitor.configVersion;
  ownedLocks.set(lockedMonitor._id.toString(), acquiredLockUntil);

  let probeResult: ProbeResult;
  try {
    probeResult = await probeFn({
      url: lockedMonitor.url,
      method: lockedMonitor.method,
      timeoutMs: lockedMonitor.timeoutMs,
      expectedStatusMin: lockedMonitor.expectedStatusMin,
      expectedStatusMax: lockedMonitor.expectedStatusMax,
      allowPrivateTargets: env.ALLOW_PRIVATE_TARGETS,
      maxResponseBytes: env.MAX_RESPONSE_BYTES,
    });

    const nextCheckAt = new Date(
      probeResult.checkedAt.getTime() + lockedMonitor.intervalSeconds * 1000,
    );

    // Atomically update monitor only if still enabled, locked by us, and configVersion matches
    const updatedMonitor = await MonitorModel.findOneAndUpdate(
      {
        _id: lockedMonitor._id,
        enabled: true,
        configVersion: capturedVersion,
        lockUntil: acquiredLockUntil,
      },
      {
        $set: {
          currentStatus: probeResult.status,
          lastCheckedAt: probeResult.checkedAt,
          nextCheckAt,
          latestResponseTimeMs: probeResult.responseTimeMs,
          latestStatusCode: probeResult.statusCode,
        },
      },
      { new: true },
    );

    if (!updatedMonitor) {
      // Config was modified, paused, or monitor deleted while probe was in flight
      return {
        skipped: true,
        reason: 'Monitor configuration changed while check was in progress; stale result discarded',
      };
    }

    const checkDoc = await CheckResultModel.create({
      monitorId: updatedMonitor._id,
      status: probeResult.status,
      statusCode: probeResult.statusCode,
      responseTimeMs: probeResult.responseTimeMs,
      failureCategory: probeResult.failureCategory,
      errorMessage: probeResult.errorMessage,
      source,
      checkedAt: probeResult.checkedAt,
    });

    await handleCheckIncidentTransition(
      updatedMonitor._id,
      probeResult.status,
      buildFailureReason(probeResult),
      probeResult.checkedAt,
    );

    return {
      skipped: false,
      monitorStatus: updatedMonitor.currentStatus,
      checkResult: {
        id: checkDoc._id.toString(),
        monitorId: checkDoc.monitorId.toString(),
        status: checkDoc.status,
        statusCode: checkDoc.statusCode,
        responseTimeMs: checkDoc.responseTimeMs,
        failureCategory: checkDoc.failureCategory,
        errorMessage: checkDoc.errorMessage,
        source: checkDoc.source,
        checkedAt: checkDoc.checkedAt.toISOString(),
      },
    };
  } catch (err) {
    logger.error({ err, monitorId }, 'Unexpected monitor check error');
    throw err;
  } finally {
    await releaseLock(lockedMonitor._id, acquiredLockUntil).catch((err) => {
      logger.error({ err, monitorId }, 'Failed to release monitor lease lock');
    });
  }
}

export async function findDueMonitors(limit: number, now: Date = new Date()): Promise<string[]> {
  const docs = await MonitorModel.find({
    enabled: true,
    $and: [
      { $or: [{ nextCheckAt: null }, { nextCheckAt: { $lte: now } }] },
      { $or: [{ lockUntil: null }, { lockUntil: { $lt: now } }] },
    ],
  })
    .sort({ nextCheckAt: 1 })
    .limit(limit)
    .select('_id')
    .lean();

  return docs.map((doc) => doc._id.toString());
}
