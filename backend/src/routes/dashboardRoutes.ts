import { Router } from 'express';
import { getDashboardStatsController } from '../controllers/dashboardController';
import { validate } from '../middleware/validate';
import { timeRangeQuerySchema } from '../validators/commonValidators';

export const dashboardRoutes = Router();

dashboardRoutes.get(
  '/stats',
  validate({ query: timeRangeQuerySchema }),
  getDashboardStatsController,
);
