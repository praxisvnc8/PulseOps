import { Request, Response } from 'express';
import { monitoringScheduler } from '../jobs/monitoringScheduler';
import { listIncidents } from '../services/incidentService';
import { executeMonitorCheck } from '../services/monitoringService';
import {
  createMonitor,
  deleteMonitor,
  getMonitorById,
  getMonitorChecks,
  listMonitors,
  pauseMonitor,
  resumeMonitor,
  updateMonitor,
} from '../services/monitorService';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import type { TimeRangeKey } from '../utils/timeRange';
import type {
  CreateMonitorInput,
  ListMonitorsQuery,
  UpdateMonitorInput,
} from '../validators/monitorValidators';

export const listMonitorsController = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListMonitorsQuery;
  const monitors = await listMonitors(query);
  sendSuccess(res, monitors);
});

export const createMonitorController = asyncHandler(async (req: Request, res: Response) => {
  const input = req.body as CreateMonitorInput;
  const monitor = await createMonitor(input);
  if (monitor.enabled) {
    monitoringScheduler.nudge();
  }
  sendSuccess(res, monitor, 201);
});

export const getMonitorByIdController = asyncHandler(async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const range = ((req.query.range as TimeRangeKey | undefined) ?? '24h');
  const detail = await getMonitorById(id, range);
  sendSuccess(res, detail);
});

export const updateMonitorController = asyncHandler(async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const input = req.body as UpdateMonitorInput;
  const result = await updateMonitor(id, input);
  if (
    result.monitor.enabled &&
    (result.historyReset || result.monitor.currentStatus === 'PENDING')
  ) {
    monitoringScheduler.nudge();
  }
  sendSuccess(res, result.monitor, 200, { historyReset: result.historyReset });
});

export const deleteMonitorController = asyncHandler(async (req: Request, res: Response) => {
  const id = req.params.id as string;
  await deleteMonitor(id);
  sendSuccess(res, { id, deleted: true });
});

export const triggerManualCheckController = asyncHandler(
  async (req: Request, res: Response) => {
    const id = req.params.id as string;
    const outcome = await executeMonitorCheck(id, 'MANUAL');
    sendSuccess(res, outcome);
  },
);

export const pauseMonitorController = asyncHandler(async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const monitor = await pauseMonitor(id);
  sendSuccess(res, monitor);
});

export const resumeMonitorController = asyncHandler(async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const monitor = await resumeMonitor(id);
  monitoringScheduler.nudge();
  sendSuccess(res, monitor);
});

export const getMonitorChecksController = asyncHandler(async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const { page, limit } = req.query as unknown as { page: number; limit: number };
  const result = await getMonitorChecks(id, { page, limit });
  sendSuccess(res, result.items, 200, result.meta);
});

export const getMonitorIncidentsController = asyncHandler(
  async (req: Request, res: Response) => {
    const id = req.params.id as string;
    const { page, limit } = req.query as unknown as { page: number; limit: number };
    const result = await listIncidents({ page, limit, monitorId: id });
    sendSuccess(res, result.items, 200, result.meta);
  },
);
