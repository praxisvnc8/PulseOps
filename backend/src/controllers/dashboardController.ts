import { Request, Response } from 'express';
import { getDashboardStats } from '../services/analyticsService';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import type { TimeRangeKey } from '../utils/timeRange';

export const getDashboardStatsController = asyncHandler(
  async (req: Request, res: Response) => {
    const range = (req.query.range as TimeRangeKey | undefined) ?? '24h';
    const stats = await getDashboardStats(range);
    sendSuccess(res, stats);
  },
);
