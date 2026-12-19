import { Request, Response } from 'express';
import { listIncidents } from '../services/incidentService';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import type { ListIncidentsQuery } from '../validators/monitorValidators';

export const listIncidentsController = asyncHandler(async (req: Request, res: Response) => {
  const query = req.query as unknown as ListIncidentsQuery;
  const result = await listIncidents({
    page: query.page,
    limit: query.limit,
    status: query.status,
    monitorId: query.monitorId,
  });
  sendSuccess(res, result.items, 200, result.meta);
});
