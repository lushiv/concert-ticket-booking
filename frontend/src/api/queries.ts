import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { getCurrentUser } from '../lib/current-user';
import { api, unwrap } from './client';
import type { BookingItem, TierCode } from './types';

export const eventsQuery = () =>
  queryOptions({
    queryKey: ['events'],
    queryFn: async () => unwrap(await api.GET('/api/events')),
  });

export const eventQuery = (eventId: string) =>
  queryOptions({
    queryKey: ['events', eventId],
    queryFn: async () => unwrap(await api.GET('/api/events/{eventId}', { params: { path: { eventId } } })),
    // Other people are buying at the same time, so keep the counts fresh.
    refetchInterval: 5_000,
  });

// Same refresh rate as eventQuery, so the list and the counts agree.
export const availableTicketsQuery = (eventId: string, tier: TierCode) =>
  infiniteQueryOptions({
    queryKey: ['events', eventId, 'tickets', tier],
    queryFn: async ({ pageParam }) =>
      unwrap(
        await api.GET('/api/events/{eventId}/tickets', {
          params: { path: { eventId }, query: { tier, limit: 20, cursor: pageParam } },
        }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchInterval: 5_000,
  });

export const bookingQuery = (bookingId: string) =>
  queryOptions({
    queryKey: ['bookings', bookingId],
    queryFn: async () =>
      unwrap(
        await api.GET('/api/bookings/{bookingId}', {
          params: { path: { bookingId }, header: { 'x-user-id': getCurrentUser().id } },
        }),
      ),
  });

export async function createBooking(input: { eventId: string; items: BookingItem[]; idempotencyKey: string }) {
  return unwrap(
    await api.POST('/api/bookings', {
      params: { header: { 'x-user-id': getCurrentUser().id, 'idempotency-key': input.idempotencyKey } },
      body: { eventId: input.eventId, items: input.items },
    }),
  );
}

export async function payBooking(bookingId: string, outcome: 'SUCCESS' | 'FAILURE') {
  return unwrap(
    await api.POST('/api/bookings/{bookingId}/pay', {
      params: { path: { bookingId }, header: { 'x-user-id': getCurrentUser().id } },
      body: { outcome },
    }),
  );
}

export async function cancelBooking(bookingId: string) {
  return unwrap(
    await api.DELETE('/api/bookings/{bookingId}', {
      params: { path: { bookingId }, header: { 'x-user-id': getCurrentUser().id } },
    }),
  );
}

export async function resetDemoData() {
  return unwrap(await api.POST('/api/demo/reset'));
}
