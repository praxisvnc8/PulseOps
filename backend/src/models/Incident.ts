import mongoose, { Document, Schema } from 'mongoose';

export type IncidentStatus = 'OPEN' | 'RESOLVED';

export interface IIncident {
  monitorId: mongoose.Types.ObjectId;
  status: IncidentStatus;
  startedAt: Date;
  resolvedAt: Date | null;
  durationMs: number | null;
  reason: string;
}

export interface IncidentDocument extends IIncident, Document {
  _id: mongoose.Types.ObjectId;
}

const incidentSchema = new Schema<IncidentDocument>(
  {
    monitorId: {
      type: Schema.Types.ObjectId,
      ref: 'Monitor',
      required: true,
    },
    status: {
      type: String,
      enum: ['OPEN', 'RESOLVED'],
      required: true,
      default: 'OPEN',
    },
    startedAt: {
      type: Date,
      required: true,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    durationMs: {
      type: Number,
      default: null,
      min: 0,
    },
    reason: {
      type: String,
      required: true,
      maxlength: 500,
    },
  },
  {
    versionKey: false,
  },
);

incidentSchema.index(
  { monitorId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'OPEN' },
  },
);
incidentSchema.index({ monitorId: 1, startedAt: -1 });
incidentSchema.index({ status: 1, startedAt: -1 });

export const IncidentModel = mongoose.model<IncidentDocument>('Incident', incidentSchema);
