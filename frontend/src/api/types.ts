import type { paths } from './schema';

// Readable names for the generated API types (run `npm run api:types` after backend changes).
type Ok<Path extends keyof paths, Method extends 'get' | 'post' | 'delete'> = paths[Path][Method] extends {
  responses: { 200: { content: { 'application/json': infer Body } } };
}
  ? Body
  : never;

export type EventSummary = Ok<'/api/events', 'get'>[number];
export type EventDetails = Ok<'/api/events/{eventId}', 'get'>;
export type Tier = EventDetails['tiers'][number];
export type TierCode = Tier['code'];
export type Booking = Ok<'/api/bookings/{bookingId}', 'get'>;
export type BookingItem = NonNullable<
  paths['/api/bookings']['post']['requestBody']
>['content']['application/json']['items'][number];
