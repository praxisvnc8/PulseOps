import { z } from 'zod';

const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;

export const objectIdSchema = z
  .string()
  .trim()
  .refine((value) => OBJECT_ID_REGEX.test(value), {
    message: 'Must be a valid 24-character hexadecimal MongoDB ObjectId',
  });

export const idParamSchema = z
  .object({
    id: objectIdSchema,
  })
  .strict();

export const paginationQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict();

export const timeRangeQuerySchema = z
  .object({
    range: z.enum(['1h', '24h', '7d']).default('24h'),
  })
  .strict();
