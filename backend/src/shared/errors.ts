import { z } from 'zod';

export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new AppError(404, 'NOT_FOUND', `${what} not found`);

const errorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});

/** Documents one error response in Swagger, with a real example body. */
export function errorResponse(description: string, code: string, message: string, details?: Record<string, unknown>) {
  return errorSchema.meta({ description, example: { error: { code, message, details } } });
}

export const validationErrorResponse = errorResponse(
  'Invalid body, params, query or headers',
  'VALIDATION_ERROR',
  'Invalid request',
  { issues: [{ path: 'body/items/0/quantity', message: 'Too small: expected number to be >=1' }] },
);
