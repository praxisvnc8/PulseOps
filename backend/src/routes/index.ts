import { Router } from 'express';
import { dashboardRoutes } from './dashboardRoutes';
import { healthRoutes } from './healthRoutes';
import { incidentRoutes } from './incidentRoutes';
import { monitorRoutes } from './monitorRoutes';

export const apiRouter = Router();

apiRouter.use('/health', healthRoutes);
apiRouter.use('/monitors', monitorRoutes);
apiRouter.use('/incidents', incidentRoutes);
apiRouter.use('/dashboard', dashboardRoutes);
