import { Router } from 'express';
import {
  createMonitorController,
  deleteMonitorController,
  getMonitorByIdController,
  getMonitorChecksController,
  getMonitorIncidentsController,
  listMonitorsController,
  pauseMonitorController,
  resumeMonitorController,
  triggerManualCheckController,
  updateMonitorController,
} from '../controllers/monitorController';
import { validate } from '../middleware/validate';
import {
  idParamSchema,
  paginationQuerySchema,
  timeRangeQuerySchema,
} from '../validators/commonValidators';
import {
  createMonitorSchema,
  listMonitorsQuerySchema,
  updateMonitorSchema,
} from '../validators/monitorValidators';

export const monitorRoutes = Router();

monitorRoutes.get('/', validate({ query: listMonitorsQuerySchema }), listMonitorsController);
monitorRoutes.post('/', validate({ body: createMonitorSchema }), createMonitorController);

monitorRoutes.get(
  '/:id',
  validate({ params: idParamSchema, query: timeRangeQuerySchema }),
  getMonitorByIdController,
);
monitorRoutes.patch(
  '/:id',
  validate({ params: idParamSchema, body: updateMonitorSchema }),
  updateMonitorController,
);
monitorRoutes.delete('/:id', validate({ params: idParamSchema }), deleteMonitorController);

monitorRoutes.post(
  '/:id/check',
  validate({ params: idParamSchema }),
  triggerManualCheckController,
);
monitorRoutes.post('/:id/pause', validate({ params: idParamSchema }), pauseMonitorController);
monitorRoutes.post('/:id/resume', validate({ params: idParamSchema }), resumeMonitorController);

monitorRoutes.get(
  '/:id/checks',
  validate({ params: idParamSchema, query: paginationQuerySchema }),
  getMonitorChecksController,
);
monitorRoutes.get(
  '/:id/incidents',
  validate({ params: idParamSchema, query: paginationQuerySchema }),
  getMonitorIncidentsController,
);
