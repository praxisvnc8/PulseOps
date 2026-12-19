import { z } from 'zod';
import { env } from '../config/env';
import { validateUrlSyntaxAndStaticTarget } from '../utils/ipSecurity';
import { objectIdSchema, paginationQuerySchema } from './commonValidators';

const monitorUrlSchema = z
  .string()
  .trim()
  .min(1, 'Endpoint URL is required')
  .max(2048, 'Endpoint URL must not exceed 2048 characters')
  .superRefine((value, ctx) => {
    const check = validateUrlSyntaxAndStaticTarget(value, env.ALLOW_PRIVATE_TARGETS);
    if (!check.allowed) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: check.reason ?? 'Invalid or disallowed URL',
      });
    }
  });

const httpMethodSchema = z.enum(['GET', 'HEAD']);
const monitorStatusSchema = z.enum(['PENDING', 'UP', 'DOWN', 'PAUSED', 'UNKNOWN']);

export const createMonitorSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Monitor name is required')
      .max(100, 'Monitor name must not exceed 100 characters'),
    url: monitorUrlSchema,
    description: z
      .string()
      .trim()
      .max(500, 'Description must not exceed 500 characters')
      .optional()
      .default(''),
    method: httpMethodSchema.default('GET'),
    intervalSeconds: z.coerce
      .number()
      .int('Interval must be an integer number of seconds')
      .min(15, 'Interval must be at least 15 seconds')
      .max(86400, 'Interval must not exceed 86400 seconds')
      .default(60),
    timeoutMs: z.coerce
      .number()
      .int('Timeout must be an integer number of milliseconds')
      .min(1000, 'Timeout must be at least 1000 ms')
      .max(30000, 'Timeout must not exceed 30000 ms')
      .default(10000),
    expectedStatusMin: z.coerce
      .number()
      .int()
      .min(100, 'Minimum expected status must be between 100 and 599')
      .max(599, 'Minimum expected status must be between 100 and 599')
      .default(200),
    expectedStatusMax: z.coerce
      .number()
      .int()
      .min(100, 'Maximum expected status must be between 100 and 599')
      .max(599, 'Maximum expected status must be between 100 and 599')
      .default(299),
    enabled: z.boolean().default(true),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.timeoutMs >= data.intervalSeconds * 1000) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['timeoutMs'],
        message: 'Request timeout must be strictly shorter than the check interval',
      });
    }
    if (data.expectedStatusMax < data.expectedStatusMin) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expectedStatusMax'],
        message: 'Maximum expected status must be greater than or equal to minimum expected status',
      });
    }
  });

export const updateMonitorSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Monitor name cannot be empty')
      .max(100, 'Monitor name must not exceed 100 characters')
      .optional(),
    url: monitorUrlSchema.optional(),
    description: z
      .string()
      .trim()
      .max(500, 'Description must not exceed 500 characters')
      .optional(),
    method: httpMethodSchema.optional(),
    intervalSeconds: z.coerce
      .number()
      .int()
      .min(15, 'Interval must be at least 15 seconds')
      .max(86400, 'Interval must not exceed 86400 seconds')
      .optional(),
    timeoutMs: z.coerce
      .number()
      .int()
      .min(1000, 'Timeout must be at least 1000 ms')
      .max(30000, 'Timeout must not exceed 30000 ms')
      .optional(),
    expectedStatusMin: z.coerce.number().int().min(100).max(599).optional(),
    expectedStatusMax: z.coerce.number().int().min(100).max(599).optional(),
    enabled: z.boolean().optional(),
    confirmReset: z.boolean().optional(),
  })
  .strict()
  .refine(
    (data) => {
      const keys = Object.keys(data).filter((k) => k !== 'confirmReset');
      return keys.length > 0;
    },
    { message: 'At least one field must be provided for update' },
  );

export const listMonitorsQuerySchema = z
  .object({
    search: z.string().trim().max(200).optional(),
    status: monitorStatusSchema.optional(),
    sortBy: z
      .enum(['name', 'status', 'responseTime', 'lastCheckedAt', 'createdAt'])
      .default('createdAt'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
    range: z.enum(['1h', '24h', '7d']).default('24h'),
  })
  .strict();

export const listIncidentsQuerySchema = paginationQuerySchema
  .extend({
    status: z.enum(['OPEN', 'RESOLVED']).optional(),
    monitorId: objectIdSchema.optional(),
  })
  .strict();

export type CreateMonitorInput = z.infer<typeof createMonitorSchema>;
export type UpdateMonitorInput = z.infer<typeof updateMonitorSchema>;
export type ListMonitorsQuery = z.infer<typeof listMonitorsQuerySchema>;
export type ListIncidentsQuery = z.infer<typeof listIncidentsQuerySchema>;
