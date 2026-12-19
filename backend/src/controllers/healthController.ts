import { Request, Response } from 'express';
import { getDatabaseStatus } from '../config/database';
import { sendSuccess } from '../utils/apiResponse';

export function getHealth(_req: Request, res: Response): void {
  const database = getDatabaseStatus();
  const isHealthy = database === 'connected';
  const statusCode = isHealthy ? 200 : 503;

  sendSuccess(
    res,
    {
      status: isHealthy ? 'ok' : 'degraded',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      database,
    },
    statusCode,
  );
}
