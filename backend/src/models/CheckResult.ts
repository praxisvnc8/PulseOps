import mongoose, { Document, Schema } from 'mongoose';
import { env } from '../config/env';

export type CheckOutcome = 'UP' | 'DOWN';
export type CheckSource = 'AUTO' | 'MANUAL';
export type FailureCategory =
  | 'HTTP_ERROR'
  | 'TIMEOUT'
  | 'DNS_ERROR'
  | 'CONNECTION_ERROR'
  | 'TLS_ERROR'
  | 'SECURITY_BLOCKED'
  | 'UNKNOWN_ERROR';

export interface ICheckResult {
  monitorId: mongoose.Types.ObjectId;
  status: CheckOutcome;
  statusCode: number | null;
  responseTimeMs: number;
  failureCategory: FailureCategory | null;
  errorMessage: string | null;
  source: CheckSource;
  checkedAt: Date;
}

export interface CheckResultDocument extends ICheckResult, Document {
  _id: mongoose.Types.ObjectId;
}

const checkResultSchema = new Schema<CheckResultDocument>(
  {
    monitorId: {
      type: Schema.Types.ObjectId,
      ref: 'Monitor',
      required: true,
    },
    status: {
      type: String,
      enum: ['UP', 'DOWN'],
      required: true,
    },
    statusCode: {
      type: Number,
      default: null,
    },
    responseTimeMs: {
      type: Number,
      required: true,
      min: 0,
    },
    failureCategory: {
      type: String,
      enum: [
        'HTTP_ERROR',
        'TIMEOUT',
        'DNS_ERROR',
        'CONNECTION_ERROR',
        'TLS_ERROR',
        'SECURITY_BLOCKED',
        'UNKNOWN_ERROR',
        null,
      ],
      default: null,
    },
    errorMessage: {
      type: String,
      default: null,
      maxlength: 500,
    },
    source: {
      type: String,
      enum: ['AUTO', 'MANUAL'],
      required: true,
    },
    checkedAt: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
  },
  {
    versionKey: false,
  },
);

checkResultSchema.index({ monitorId: 1, checkedAt: -1 });
checkResultSchema.index({ checkedAt: -1 });
checkResultSchema.index(
  { checkedAt: 1 },
  { expireAfterSeconds: env.CHECK_RETENTION_DAYS * 86400 },
);

export const CheckResultModel = mongoose.model<CheckResultDocument>(
  'CheckResult',
  checkResultSchema,
);
