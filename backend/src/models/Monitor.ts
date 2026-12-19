import mongoose, { Document, Schema } from 'mongoose';

export type HttpMethod = 'GET' | 'HEAD';
export type MonitorStatus = 'PENDING' | 'UP' | 'DOWN' | 'PAUSED' | 'UNKNOWN';

export interface IMonitor {
  name: string;
  url: string;
  description: string;
  method: HttpMethod;
  intervalSeconds: number;
  timeoutMs: number;
  expectedStatusMin: number;
  expectedStatusMax: number;
  enabled: boolean;
  currentStatus: MonitorStatus;
  lastCheckedAt: Date | null;
  nextCheckAt: Date | null;
  latestResponseTimeMs: number | null;
  latestStatusCode: number | null;
  configVersion: number;
  lockUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MonitorDocument extends IMonitor, Document {
  _id: mongoose.Types.ObjectId;
}

const monitorSchema = new Schema<MonitorDocument>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 100,
    },
    url: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2048,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    method: {
      type: String,
      enum: ['GET', 'HEAD'],
      default: 'GET',
      required: true,
    },
    intervalSeconds: {
      type: Number,
      required: true,
      min: 15,
      max: 86400,
      default: 60,
    },
    timeoutMs: {
      type: Number,
      required: true,
      min: 1000,
      max: 30000,
      default: 10000,
    },
    expectedStatusMin: {
      type: Number,
      required: true,
      min: 100,
      max: 599,
      default: 200,
    },
    expectedStatusMax: {
      type: Number,
      required: true,
      min: 100,
      max: 599,
      default: 299,
    },
    enabled: {
      type: Boolean,
      default: true,
      required: true,
    },
    currentStatus: {
      type: String,
      enum: ['PENDING', 'UP', 'DOWN', 'PAUSED', 'UNKNOWN'],
      default: 'PENDING',
      required: true,
    },
    lastCheckedAt: {
      type: Date,
      default: null,
    },
    nextCheckAt: {
      type: Date,
      default: () => new Date(),
    },
    latestResponseTimeMs: {
      type: Number,
      default: null,
    },
    latestStatusCode: {
      type: Number,
      default: null,
    },
    configVersion: {
      type: Number,
      default: 1,
      required: true,
    },
    lockUntil: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

monitorSchema.index({ enabled: 1, nextCheckAt: 1, lockUntil: 1 });
monitorSchema.index({ currentStatus: 1, name: 1 });

export const MonitorModel = mongoose.model<MonitorDocument>('Monitor', monitorSchema);
