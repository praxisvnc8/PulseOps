import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startFixtureServer, type FixtureServer } from '../helpers/fixtureServer';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI =
  process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/pulseops_test';
process.env.ALLOW_PRIVATE_TARGETS = 'true';
process.env.SCHEDULER_ENABLED = 'false';

let app: Express;
let fixture: FixtureServer;
let connectDatabase: (uri: string) => Promise<typeof mongoose>;
let disconnectDatabase: () => Promise<void>;
let MonitorModel: typeof import('../../src/models/Monitor').MonitorModel;
let CheckResultModel: typeof import('../../src/models/CheckResult').CheckResultModel;
let IncidentModel: typeof import('../../src/models/Incident').IncidentModel;
let executeMonitorCheck: typeof import('../../src/services/monitoringService').executeMonitorCheck;
let releaseAllOwnedLocks: typeof import('../../src/services/monitoringService').releaseAllOwnedLocks;
let handleCheckIncidentTransition: typeof import('../../src/services/incidentService').handleCheckIncidentTransition;

describe('PulseOps API & Monitoring Engine Integration', () => {
  beforeAll(async () => {
    const dbMod = await import('../../src/config/database');
    const appMod = await import('../../src/app');
    const monitorMod = await import('../../src/models/Monitor');
    const checkMod = await import('../../src/models/CheckResult');
    const incidentMod = await import('../../src/models/Incident');
    const monitoringMod = await import('../../src/services/monitoringService');

    connectDatabase = dbMod.connectDatabase;
    disconnectDatabase = dbMod.disconnectDatabase;
    MonitorModel = monitorMod.MonitorModel;
    CheckResultModel = checkMod.CheckResultModel;
    IncidentModel = incidentMod.IncidentModel;
    executeMonitorCheck = monitoringMod.executeMonitorCheck;
    releaseAllOwnedLocks = monitoringMod.releaseAllOwnedLocks;
    handleCheckIncidentTransition = (await import('../../src/services/incidentService'))
      .handleCheckIncidentTransition;

    await connectDatabase(process.env.MONGODB_URI!);
    await Promise.all([
      MonitorModel.init(),
      CheckResultModel.init(),
      IncidentModel.init(),
    ]);

    app = appMod.createApp();
    fixture = await startFixtureServer();
  });

  beforeEach(async () => {
    fixture.resetHits();
    await Promise.all([
      MonitorModel.deleteMany({}),
      CheckResultModel.deleteMany({}),
      IncidentModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    if (fixture) {
      await fixture.close();
    }
    if (mongoose.connection.readyState === 1 && mongoose.connection.name.includes('test')) {
      await mongoose.connection.dropDatabase();
    }
    if (disconnectDatabase) {
      await disconnectDatabase();
    }
  });

  it('returns healthy status from /api/v1/health when connected to MongoDB', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.database).toBe('connected');
  });

  it('supports monitor CRUD, validation errors, invalid ObjectId, and unknown routes', async () => {
    // Unknown route
    const notFound = await request(app).get('/api/v1/does-not-exist');
    expect(notFound.status).toBe(404);
    expect(notFound.body.error.code).toBe('ROUTE_NOT_FOUND');

    // Malformed JSON
    const badJson = await request(app)
      .post('/api/v1/monitors')
      .set('Content-Type', 'application/json')
      .send('{"name": ');
    expect(badJson.status).toBe(400);
    expect(badJson.body.error.code).toBe('INVALID_JSON');

    // Invalid body
    const invalid = await request(app).post('/api/v1/monitors').send({
      name: '',
      url: 'ftp://invalid.local',
      intervalSeconds: 15,
      timeoutMs: 20000,
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(invalid.body.error.details)).toBe(true);

    // Invalid Mongo ObjectId
    const badId = await request(app).get('/api/v1/monitors/not-an-id');
    expect(badId.status).toBe(400);
    expect(badId.body.error.code).toBe('VALIDATION_ERROR');

    // Non-existent ObjectId
    const missingId = new mongoose.Types.ObjectId().toString();
    const missing = await request(app).get(`/api/v1/monitors/${missingId}`);
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('MONITOR_NOT_FOUND');

    // Create valid monitor
    const created = await request(app).post('/api/v1/monitors').send({
      name: 'Fixture OK',
      url: `${fixture.baseUrl}/ok`,
      description: 'Primary health endpoint',
      intervalSeconds: 30,
      timeoutMs: 5000,
    });
    expect(created.status).toBe(201);
    expect(created.body.data.currentStatus).toBe('PENDING');
    expect(created.body.data.method).toBe('GET');
    expect(created.body.data.expectedStatusMin).toBe(200);
    expect(created.body.data.expectedStatusMax).toBe(299);
    const monitorId = created.body.data.id as string;

    // Search & filter
    const listRes = await request(app).get('/api/v1/monitors?search=Fixture&status=PENDING');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].id).toBe(monitorId);

    // Reject cross-field invalid PATCH (timeout >= existing interval 30s)
    const badPatch = await request(app)
      .patch(`/api/v1/monitors/${monitorId}`)
      .send({ timeoutMs: 30000 });
    expect(badPatch.status).toBe(400);
    expect(badPatch.body.error.code).toBe('VALIDATION_ERROR');

    // Reject reverse cross-field PATCH (expectedStatusMin > default expectedStatusMax 299)
    const badStatusPatch = await request(app)
      .patch(`/api/v1/monitors/${monitorId}`)
      .send({ expectedStatusMin: 300 });
    expect(badStatusPatch.status).toBe(400);
    expect(badStatusPatch.body.error.code).toBe('VALIDATION_ERROR');

    // Reject reverse interval PATCH (intervalSeconds 15s <= existing timeout 20000ms)
    const highTimeoutMonitor = await request(app).post('/api/v1/monitors').send({
      name: 'High Timeout Monitor',
      url: `${fixture.baseUrl}/ok`,
      intervalSeconds: 60,
      timeoutMs: 20000,
    });
    const badIntervalPatch = await request(app)
      .patch(`/api/v1/monitors/${highTimeoutMonitor.body.data.id as string}`)
      .send({ intervalSeconds: 15 });
    expect(badIntervalPatch.status).toBe(400);
    expect(badIntervalPatch.body.error.code).toBe('VALIDATION_ERROR');
    await request(app).delete(`/api/v1/monitors/${highTimeoutMonitor.body.data.id as string}`);

    // Update non-target field cleanly
    const updated = await request(app)
      .patch(`/api/v1/monitors/${monitorId}`)
      .send({ name: 'Fixture Renamed', intervalSeconds: 60 });
    expect(updated.status).toBe(200);
    expect(updated.body.data.name).toBe('Fixture Renamed');
    expect(updated.body.meta.historyReset).toBe(false);

    // Delete cascades cleanly
    const deleted = await request(app).delete(`/api/v1/monitors/${monitorId}`);
    expect(deleted.status).toBe(200);
    expect(deleted.body.data.deleted).toBe(true);

    const afterDelete = await request(app).get(`/api/v1/monitors/${monitorId}`);
    expect(afterDelete.status).toBe(404);
  });

  it('tracks UP/DOWN transitions, prevents duplicate incidents, keeps incident open while paused, and resolves on recovery', async () => {
    const created = await request(app).post('/api/v1/monitors').send({
      name: 'Failing Service',
      url: `${fixture.baseUrl}/error-500`,
      intervalSeconds: 30,
      timeoutMs: 5000,
    });
    const monitorId = created.body.data.id as string;

    // First failing check -> DOWN + opens incident
    const fail1 = await request(app).post(`/api/v1/monitors/${monitorId}/check`);
    expect(fail1.status).toBe(200);
    expect(fail1.body.data.checkResult.status).toBe('DOWN');
    expect(fail1.body.data.checkResult.statusCode).toBe(500);
    expect(fail1.body.data.monitorStatus).toBe('DOWN');

    // Second failing check -> does NOT create duplicate OPEN incident
    const fail2 = await request(app).post(`/api/v1/monitors/${monitorId}/check`);
    expect(fail2.status).toBe(200);
    expect(fail2.body.data.checkResult.status).toBe('DOWN');

    const openIncidents = await request(app).get(`/api/v1/incidents?status=OPEN`);
    expect(openIncidents.status).toBe(200);
    expect(openIncidents.body.data).toHaveLength(1);
    expect(openIncidents.body.data[0].monitorId).toBe(monitorId);
    expect(openIncidents.body.data[0].status).toBe('OPEN');

    // Pause while incident is OPEN -> incident remains OPEN, manual check rejected
    const paused = await request(app).post(`/api/v1/monitors/${monitorId}/pause`);
    expect(paused.status).toBe(200);
    expect(paused.body.data.currentStatus).toBe('PAUSED');

    const stillOpen = await request(app).get(`/api/v1/incidents?status=OPEN`);
    expect(stillOpen.body.data).toHaveLength(1);

    const checkWhilePaused = await request(app).post(`/api/v1/monitors/${monitorId}/check`);
    expect(checkWhilePaused.status).toBe(409);
    expect(checkWhilePaused.body.error.code).toBe('MONITOR_PAUSED');

    // Resume and verify a subsequent failure keeps the same incident OPEN without duplicates
    const resumed = await request(app).post(`/api/v1/monitors/${monitorId}/resume`);
    expect(resumed.status).toBe(200);
    expect(resumed.body.data.currentStatus).toBe('PENDING');

    const failAfterResume = await request(app).post(`/api/v1/monitors/${monitorId}/check`);
    expect(failAfterResume.status).toBe(200);
    expect(failAfterResume.body.data.checkResult.status).toBe('DOWN');
    expect((await request(app).get('/api/v1/incidents?status=OPEN')).body.data).toHaveLength(1);

    // Simulate recovery (update DB url directly to keep history intact for recovery test)
    await MonitorModel.updateOne({ _id: monitorId }, { $set: { url: `${fixture.baseUrl}/ok` } });

    const recovered = await request(app).post(`/api/v1/monitors/${monitorId}/check`);
    expect(recovered.status).toBe(200);
    expect(recovered.body.data.checkResult.status).toBe('UP');
    expect(recovered.body.data.monitorStatus).toBe('UP');

    const resolvedIncidents = await request(app).get(`/api/v1/incidents?status=RESOLVED`);
    expect(resolvedIncidents.status).toBe(200);
    expect(resolvedIncidents.body.data).toHaveLength(1);
    expect(resolvedIncidents.body.data[0].durationMs).toBeGreaterThanOrEqual(0);
    expect(resolvedIncidents.body.data[0].resolvedAt).not.toBeNull();

    // Verify check history pagination
    const page1 = await request(app).get(`/api/v1/monitors/${monitorId}/checks?page=1&limit=2`);
    expect(page1.status).toBe(200);
    expect(page1.body.data).toHaveLength(2);
    expect(page1.body.meta.total).toBe(4);
    expect(page1.body.meta.totalPages).toBe(2);
    expect(page1.body.data[0].status).toBe('UP'); // newest first

    // Deleting monitor cascades check results and incidents
    await request(app).delete(`/api/v1/monitors/${monitorId}`);
    expect(await CheckResultModel.countDocuments({ monitorId })).toBe(0);
    expect(await IncidentModel.countDocuments({ monitorId })).toBe(0);
  });

  it('prevents duplicate OPEN incidents under concurrent transitions', async () => {
    const created = await request(app).post('/api/v1/monitors').send({
      name: 'Concurrent Incident Test',
      url: `${fixture.baseUrl}/error-500`,
    });
    const monitorObjectId = new mongoose.Types.ObjectId(created.body.data.id as string);
    const checkedAt = new Date();

    await Promise.all([
      handleCheckIncidentTransition(monitorObjectId, 'DOWN', 'HTTP 500', checkedAt),
      handleCheckIncidentTransition(monitorObjectId, 'DOWN', 'HTTP 500', checkedAt),
      handleCheckIncidentTransition(monitorObjectId, 'DOWN', 'HTTP 500', checkedAt),
      handleCheckIncidentTransition(monitorObjectId, 'DOWN', 'HTTP 500', checkedAt),
    ]);

    expect(await IncidentModel.countDocuments({ monitorId: monitorObjectId, status: 'OPEN' })).toBe(1);
  });

  it('requires explicit confirmReset=true on URL/method change, rejects unknown keys, and rolls back on deletion failure', async () => {
    const emptyIncidents = await request(app).get('/api/v1/incidents');
    expect(emptyIncidents.status).toBe(200);
    expect(emptyIncidents.body.meta.total).toBe(0);
    expect(emptyIncidents.body.meta.totalPages).toBe(0);

    const unknownQuery = await request(app).get('/api/v1/monitors?unknownParam=1');
    expect(unknownQuery.status).toBe(400);
    expect(unknownQuery.body.error.code).toBe('VALIDATION_ERROR');

    const created = await request(app).post('/api/v1/monitors').send({
      name: 'Reset Test',
      url: `${fixture.baseUrl}/error-500`,
    });
    const monitorId = created.body.data.id as string;

    const emptyChecks = await request(app).get(`/api/v1/monitors/${monitorId}/checks`);
    expect(emptyChecks.status).toBe(200);
    expect(emptyChecks.body.meta.total).toBe(0);
    expect(emptyChecks.body.meta.totalPages).toBe(0);

    await request(app).post(`/api/v1/monitors/${monitorId}/check`);
    expect(await CheckResultModel.countDocuments({ monitorId })).toBe(1);
    expect(await IncidentModel.countDocuments({ monitorId })).toBe(1);

    const rejectedOmitted = await request(app)
      .patch(`/api/v1/monitors/${monitorId}`)
      .send({ url: `${fixture.baseUrl}/ok` });
    expect(rejectedOmitted.status).toBe(409);
    expect(rejectedOmitted.body.error.code).toBe('TARGET_CHANGE_CONFIRMATION_REQUIRED');

    const rejectedFalse = await request(app)
      .patch(`/api/v1/monitors/${monitorId}`)
      .send({ url: `${fixture.baseUrl}/ok`, confirmReset: false });
    expect(rejectedFalse.status).toBe(409);
    expect(rejectedFalse.body.error.code).toBe('TARGET_CHANGE_CONFIRMATION_REQUIRED');

    // Simulate cascading delete failure and verify compensating rollback restores monitor fields
    const deleteSpy = vi
      .spyOn(CheckResultModel, 'deleteMany')
      .mockRejectedValueOnce(new Error('Simulated delete failure'));
    const failedReset = await request(app)
      .patch(`/api/v1/monitors/${monitorId}`)
      .send({ url: `${fixture.baseUrl}/ok`, confirmReset: true });
    expect(failedReset.status).toBe(500);
    deleteSpy.mockRestore();

    const rolledBack = await MonitorModel.findById(monitorId).lean();
    expect(rolledBack?.url).toBe(`${fixture.baseUrl}/error-500`);
    expect(rolledBack?.currentStatus).toBe('DOWN');
    expect(await CheckResultModel.countDocuments({ monitorId })).toBe(1);
    expect(await IncidentModel.countDocuments({ monitorId })).toBe(1);

    const confirmed = await request(app)
      .patch(`/api/v1/monitors/${monitorId}`)
      .send({ url: `${fixture.baseUrl}/ok`, confirmReset: true });
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.meta.historyReset).toBe(true);
    expect(confirmed.body.data.currentStatus).toBe('PENDING');
    expect(await CheckResultModel.countDocuments({ monitorId })).toBe(0);
    expect(await IncidentModel.countDocuments({ monitorId })).toBe(0);
  });

  it('prevents overlapping concurrent checks on the same monitor', async () => {
    const created = await request(app).post('/api/v1/monitors').send({
      name: 'Slow Endpoint',
      url: `${fixture.baseUrl}/medium`,
      intervalSeconds: 30,
      timeoutMs: 3000,
    });
    const monitorId = created.body.data.id as string;

    const first = request(app).post(`/api/v1/monitors/${monitorId}/check`).then((r) => r);
    // Give the first request a moment to acquire the MongoDB lease
    await new Promise((resolve) => setTimeout(resolve, 60));
    const second = await request(app).post(`/api/v1/monitors/${monitorId}/check`);

    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('CHECK_IN_PROGRESS');

    const firstRes = await first;
    expect(firstRes.status).toBe(200);
    expect(firstRes.body.data.checkResult.status).toBe('UP');
  });

  it('discards stale in-flight probe results if the monitor is paused mid-flight', async () => {
    const created = await request(app).post('/api/v1/monitors').send({
      name: 'Race Guard',
      url: `${fixture.baseUrl}/ok`,
    });
    const monitorId = created.body.data.id as string;

    const outcome = await executeMonitorCheck(monitorId, 'AUTO', async () => {
      await request(app).post(`/api/v1/monitors/${monitorId}/pause`);
      return {
        status: 'DOWN',
        statusCode: 500,
        responseTimeMs: 42,
        failureCategory: 'HTTP_ERROR',
        errorMessage: 'Simulated stale failure',
        checkedAt: new Date(),
      };
    });

    expect(outcome.skipped).toBe(true);
    const refreshed = await request(app).get(`/api/v1/monitors/${monitorId}`);
    expect(refreshed.body.data.monitor.currentStatus).toBe('PAUSED');
    expect(await CheckResultModel.countDocuments({ monitorId })).toBe(0);
    expect(await IncidentModel.countDocuments({ monitorId })).toBe(0);
  });

  it('discards stale in-flight probe results when intervalSeconds changes and releases owned locks on shutdown', async () => {
    const created = await request(app).post('/api/v1/monitors').send({
      name: 'Interval Race',
      url: `${fixture.baseUrl}/ok`,
      intervalSeconds: 60,
      timeoutMs: 5000,
    });
    const monitorId = created.body.data.id as string;

    const outcome = await executeMonitorCheck(monitorId, 'AUTO', async () => {
      await request(app)
        .patch(`/api/v1/monitors/${monitorId}`)
        .send({ intervalSeconds: 300 });
      return {
        status: 'UP',
        statusCode: 200,
        responseTimeMs: 25,
        failureCategory: null,
        errorMessage: null,
        checkedAt: new Date(),
      };
    });

    expect(outcome.skipped).toBe(true);
    expect(await CheckResultModel.countDocuments({ monitorId })).toBe(0);

    // Verify shutdown lock cleanup releases active leases owned by this process
    let resolveProbe!: () => void;
    const probeGate = new Promise<void>((resolve) => {
      resolveProbe = resolve;
    });

    const pendingCheck = executeMonitorCheck(monitorId, 'AUTO', async () => {
      await probeGate;
      return {
        status: 'UP',
        statusCode: 200,
        responseTimeMs: 12,
        failureCategory: null,
        errorMessage: null,
        checkedAt: new Date(),
      };
    });

    await new Promise((resolve) => setTimeout(resolve, 40));
    const beforeRelease = await MonitorModel.findById(monitorId).lean();
    expect(beforeRelease?.lockUntil).not.toBeNull();

    await releaseAllOwnedLocks();
    const afterRelease = await MonitorModel.findById(monitorId).lean();
    expect(afterRelease?.lockUntil).toBeNull();

    resolveProbe();
    const lateOutcome = await pendingCheck;
    expect(lateOutcome.skipped).toBe(true);
  });

  it('computes accurate empty and mixed dashboard/monitor analytics excluding failures from latency', async () => {
    // Empty database returns null (UI displays N/A), never misleading zero
    const emptyStats = await request(app).get('/api/v1/dashboard/stats?range=24h');
    expect(emptyStats.status).toBe(200);
    expect(emptyStats.body.data.metrics.uptimePercentage).toBeNull();
    expect(emptyStats.body.data.metrics.avgResponseTimeMs).toBeNull();
    expect(emptyStats.body.data.counts.total).toBe(0);

    const monitorRes = await request(app).post('/api/v1/monitors').send({
      name: 'Analytics API',
      url: `${fixture.baseUrl}/ok`,
    });
    const monitorId = new mongoose.Types.ObjectId(monitorRes.body.data.id as string);
    const now = Date.now();

    await CheckResultModel.insertMany([
      {
        monitorId,
        status: 'UP',
        statusCode: 200,
        responseTimeMs: 100,
        failureCategory: null,
        errorMessage: null,
        source: 'AUTO',
        checkedAt: new Date(now - 5 * 60_000),
      },
      {
        monitorId,
        status: 'UP',
        statusCode: 200,
        responseTimeMs: 200,
        failureCategory: null,
        errorMessage: null,
        source: 'AUTO',
        checkedAt: new Date(now - 4 * 60_000),
      },
      {
        monitorId,
        status: 'DOWN',
        statusCode: 503,
        responseTimeMs: 900,
        failureCategory: 'HTTP_ERROR',
        errorMessage: 'Service unavailable',
        source: 'AUTO',
        checkedAt: new Date(now - 3 * 60_000),
      },
      {
        monitorId,
        status: 'UP',
        statusCode: 200,
        responseTimeMs: 300,
        failureCategory: null,
        errorMessage: null,
        source: 'MANUAL',
        checkedAt: new Date(now - 2 * 60_000),
      },
    ]);

    // Pause the monitor to verify historical checks remain included in dashboard analytics
    await request(app).post(`/api/v1/monitors/${monitorId.toString()}/pause`);

    const stats = await request(app).get('/api/v1/dashboard/stats?range=1h');
    expect(stats.status).toBe(200);
    expect(stats.body.data.counts.paused).toBe(1);
    expect(stats.body.data.metrics.totalChecks).toBe(4);
    expect(stats.body.data.metrics.successfulChecks).toBe(3);
    expect(stats.body.data.metrics.failedChecks).toBe(1);
    expect(stats.body.data.metrics.uptimePercentage).toBe(75);
    // Average of [100, 200, 300] = 200 (900ms failure excluded!)
    expect(stats.body.data.metrics.avgResponseTimeMs).toBe(200);

    const detail = await request(app).get(`/api/v1/monitors/${monitorId.toString()}?range=1h`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.metrics.minResponseTimeMs).toBe(100);
    expect(detail.body.data.metrics.maxResponseTimeMs).toBe(300);
    const failedPoint = detail.body.data.latencySeries.find(
      (p: { status: string }) => p.status === 'DOWN',
    );
    expect(failedPoint.responseTimeMs).toBeNull();
  });

  it('handles out-of-window checks and DOWN-only windows accurately in analytics', async () => {
    const monitorRes = await request(app).post('/api/v1/monitors').send({
      name: 'Window Edge Monitor',
      url: `${fixture.baseUrl}/error-500`,
    });
    const monitorId = new mongoose.Types.ObjectId(monitorRes.body.data.id as string);
    const now = Date.now();

    // Older check outside the 1h window
    await CheckResultModel.create({
      monitorId,
      status: 'UP',
      statusCode: 200,
      responseTimeMs: 55,
      failureCategory: null,
      errorMessage: null,
      source: 'AUTO',
      checkedAt: new Date(now - 2 * 60 * 60_000),
    });

    const emptyWindow = await request(app).get(`/api/v1/monitors/${monitorId.toString()}?range=1h`);
    expect(emptyWindow.status).toBe(200);
    expect(emptyWindow.body.data.metrics.totalChecks).toBe(0);
    expect(emptyWindow.body.data.metrics.uptimePercentage).toBeNull();
    expect(emptyWindow.body.data.metrics.avgResponseTimeMs).toBeNull();
    expect(emptyWindow.body.data.latencySeries).toHaveLength(0);

    // Add a DOWN-only check inside the 1h window
    await CheckResultModel.create({
      monitorId,
      status: 'DOWN',
      statusCode: 500,
      responseTimeMs: 320,
      failureCategory: 'HTTP_ERROR',
      errorMessage: 'Server error',
      source: 'AUTO',
      checkedAt: new Date(now - 2 * 60_000),
    });

    const downOnly = await request(app).get(`/api/v1/monitors/${monitorId.toString()}?range=1h`);
    expect(downOnly.status).toBe(200);
    expect(downOnly.body.data.metrics.totalChecks).toBe(1);
    expect(downOnly.body.data.metrics.uptimePercentage).toBe(0);
    expect(downOnly.body.data.metrics.avgResponseTimeMs).toBeNull();
    expect(downOnly.body.data.metrics.minResponseTimeMs).toBeNull();
    expect(downOnly.body.data.metrics.maxResponseTimeMs).toBeNull();
    expect(downOnly.body.data.latencySeries).toHaveLength(1);
    expect(downOnly.body.data.latencySeries[0].responseTimeMs).toBeNull();
  });
});
