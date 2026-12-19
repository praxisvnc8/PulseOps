import mongoose from 'mongoose';
import type { CheckOutcome } from '../models/CheckResult';
import { IncidentDocument, IncidentModel, IncidentStatus } from '../models/Incident';
import type { PaginationMeta } from '../utils/apiResponse';

export interface IncidentDto {
  id: string;
  monitorId: string;
  monitorName: string;
  monitorUrl: string;
  status: IncidentStatus;
  startedAt: string;
  resolvedAt: string | null;
  durationMs: number | null;
  reason: string;
}

interface PopulatedIncident extends Omit<IncidentDocument, 'monitorId'> {
  monitorId:
    | mongoose.Types.ObjectId
    | {
        _id: mongoose.Types.ObjectId;
        name: string;
        url: string;
      }
    | null;
}

function serializeIncident(doc: PopulatedIncident): IncidentDto {
  const populated = doc.monitorId;
  const isPopulatedObject =
    populated !== null && typeof populated === 'object' && 'name' in populated;

  return {
    id: doc._id.toString(),
    monitorId: isPopulatedObject
      ? populated._id.toString()
      : populated
        ? populated.toString()
        : '',
    monitorName: isPopulatedObject ? populated.name : 'Deleted Monitor',
    monitorUrl: isPopulatedObject ? populated.url : '',
    status: doc.status,
    startedAt: doc.startedAt.toISOString(),
    resolvedAt: doc.resolvedAt ? doc.resolvedAt.toISOString() : null,
    durationMs: doc.durationMs,
    reason: doc.reason,
  };
}

export async function handleCheckIncidentTransition(
  monitorId: mongoose.Types.ObjectId,
  outcome: CheckOutcome,
  reason: string,
  checkedAt: Date,
): Promise<void> {
  if (outcome === 'DOWN') {
    const existingOpen = await IncidentModel.findOne({
      monitorId,
      status: 'OPEN',
    }).select('_id');

    if (existingOpen) {
      return;
    }

    try {
      await IncidentModel.create({
        monitorId,
        status: 'OPEN',
        startedAt: checkedAt,
        resolvedAt: null,
        durationMs: null,
        reason: reason.slice(0, 500),
      });
    } catch (err) {
      const mongoErr = err as { code?: number };
      // Partial unique index guarantees at most one OPEN incident under concurrency
      if (mongoErr?.code === 11000) {
        return;
      }
      throw err;
    }
    return;
  }

  const openIncident = await IncidentModel.findOne({
    monitorId,
    status: 'OPEN',
  });

  if (!openIncident) {
    return;
  }

  const durationMs = Math.max(0, checkedAt.getTime() - openIncident.startedAt.getTime());
  await IncidentModel.updateOne(
    { _id: openIncident._id, status: 'OPEN' },
    {
      $set: {
        status: 'RESOLVED',
        resolvedAt: checkedAt,
        durationMs,
      },
    },
  );
}

export async function listIncidents(params: {
  page: number;
  limit: number;
  status?: IncidentStatus;
  monitorId?: string;
}): Promise<{ items: IncidentDto[]; meta: PaginationMeta }> {
  const filter: mongoose.FilterQuery<IncidentDocument> = {};
  if (params.status) {
    filter.status = params.status;
  }
  if (params.monitorId) {
    filter.monitorId = new mongoose.Types.ObjectId(params.monitorId);
  }

  const skip = (params.page - 1) * params.limit;

  const [docs, total] = await Promise.all([
    IncidentModel.find(filter)
      .sort({ startedAt: -1 })
      .skip(skip)
      .limit(params.limit)
      .populate<{ monitorId: { _id: mongoose.Types.ObjectId; name: string; url: string } }>({
        path: 'monitorId',
        select: 'name url',
      })
      .lean<PopulatedIncident[]>(),
    IncidentModel.countDocuments(filter),
  ]);

  return {
    items: docs.map(serializeIncident),
    meta: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / params.limit),
    },
  };
}

export async function getRecentIncidents(limit = 6): Promise<IncidentDto[]> {
  const docs = await IncidentModel.find()
    .sort({ startedAt: -1 })
    .limit(limit)
    .populate<{ monitorId: { _id: mongoose.Types.ObjectId; name: string; url: string } }>({
      path: 'monitorId',
      select: 'name url',
    })
    .lean<PopulatedIncident[]>();

  return docs.map(serializeIncident);
}

export async function deleteIncidentsForMonitor(
  monitorId: mongoose.Types.ObjectId,
): Promise<void> {
  await IncidentModel.deleteMany({ monitorId });
}
