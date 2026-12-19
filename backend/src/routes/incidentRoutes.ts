import { Router } from 'express';
import { listIncidentsController } from '../controllers/incidentController';
import { validate } from '../middleware/validate';
import { listIncidentsQuerySchema } from '../validators/monitorValidators';

export const incidentRoutes = Router();

incidentRoutes.get('/', validate({ query: listIncidentsQuerySchema }), listIncidentsController);
