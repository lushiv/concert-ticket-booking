import createClient from 'openapi-fetch';
import { getCurrentUser } from '../lib/current-user';
import type { paths } from './schema';

export const api = createClient<paths>({
  baseUrl: window.location.origin,
  // Resolve fetch on every call (not once at startup) so test mocks can intercept it.
  fetch: (request) => globalThis.fetch(request),
});

api.use({
  onRequest({ request }) {
    request.headers.set('X-User-Id', getCurrentUser());
    return request;
  },
});

type ErrorBody = { error?: { code?: string; message?: string; details?: Record<string, unknown> } };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

/** Returns the response data, or throws ApiError so React Query treats it as a failure. */
export function unwrap<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (result.response.ok) return result.data as T;

  const { error } = (result.error ?? {}) as ErrorBody;
  throw new ApiError(
    result.response.status,
    error?.code ?? 'UNKNOWN_ERROR',
    error?.message ?? 'Something went wrong. Please try again.',
    error?.details,
  );
}
