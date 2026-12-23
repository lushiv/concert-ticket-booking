// Load test for double-booking: many buyers try to book the scarcest tier at the same moment,
// then all of them click the same seat, then one buyer retries the same request many times.
// Talks to the HTTP API only, so it works against any running deployment.
// Cancels every booking it made at the end, so it can be run again.
//
//   npm run load:race -w backend
//   API_URL=http://localhost:8080/api BUYERS=1000 npm run load:race -w backend
import { randomUUID } from 'node:crypto';

const API_URL = process.env.API_URL ?? 'http://localhost:3000/api';
const BUYERS = Number(process.env.BUYERS ?? 300);
const DUPLICATE_RETRIES = 20;

type Tier = { code: string; availableQuantity: number };
type Event = { id: string; name: string; tiers: Tier[] };
type Booking = { id: string; tickets: { id: string }[] };
type Item = { tier: string; quantity: number } | { tier: string; ticketIds: string[] };
type Result = { status: number; ms: number; booking?: Booking; userId: string };

async function getEvent(id: string): Promise<Event> {
  return (await fetch(`${API_URL}/events/${id}`)).json() as Promise<Event>;
}

async function book(eventId: string, item: Item, userId: string, key = randomUUID()): Promise<Result> {
  const start = performance.now();
  const response = await fetch(`${API_URL}/bookings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-user-id': userId, 'idempotency-key': key },
    body: JSON.stringify({ eventId, items: [item] }),
  });
  const body = await response.json();
  return { status: response.status, ms: performance.now() - start, booking: response.ok ? body : undefined, userId };
}

function percentile(values: number[], p: number) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil((p / 100) * sorted.length) - 1] ?? 0;
}

const summaries = (await (await fetch(`${API_URL}/events`)).json()) as { id: string }[];
const events = await Promise.all(summaries.map((event) => getEvent(event.id)));
const tiers = events
  .flatMap((event) => event.tiers.map((tier) => ({ event, tier })))
  .filter(({ tier }) => tier.availableQuantity > 0)
  .sort((a, b) => a.tier.availableQuantity - b.tier.availableQuantity);
// The scarcest tier gives the most contention; the largest one leaves room for the retry test.
const scarce = tiers[0];
const plenty = tiers.at(-1);
if (!scarce || !plenty) throw new Error('Nothing left to book. Reset the data with: docker compose down -v');

// 1. Race: every buyer wants the same few tickets.
const { event, tier } = scarce;
const before = tier.availableQuantity;
console.log(`Race: ${event.name}, ${tier.code}, ${before} left. ${BUYERS} buyers book 1-2 each at the same moment.`);

const results = await Promise.all(
  Array.from({ length: BUYERS }, (_, i) =>
    book(event.id, { tier: tier.code, quantity: 1 + (i % 2) }, `load-buyer-${i}`),
  ),
);
const after = (await getEvent(event.id)).tiers.find((t) => t.code === tier.code)!.availableQuantity;
const won = results.filter((r) => r.booking);
const tickets = won.flatMap((r) => r.booking!.tickets.map((ticket) => ticket.id));
const latencies = results.map((r) => r.ms);
const count = (status: number) => results.filter((r) => r.status === status).length;

console.log(`  ${count(201)} booked (${tickets.length} tickets), ${count(409)} told sold out, ${after} left after`);
console.log(
  `  latency p50 ${percentile(latencies, 50).toFixed(0)} ms, p95 ${percentile(latencies, 95).toFixed(0)} ms, max ${Math.max(...latencies).toFixed(0)} ms`,
);

// 2. Same seat: every buyer clicks the same VIP seat.
const seatEvent = events.find((e) => e.tiers.some((t) => t.code === 'VIP' && t.availableQuantity > 0))!;
const seatPage = await (await fetch(`${API_URL}/events/${seatEvent.id}/tickets?tier=VIP&limit=1`)).json();
const seat = seatPage.tickets[0] as { id: string; seatLabel: string };
console.log(`\nSame seat: ${seatEvent.name}, ${seat.seatLabel}. ${BUYERS} buyers pick it at the same moment.`);
const seatResults = await Promise.all(
  Array.from({ length: BUYERS }, (_, i) => book(seatEvent.id, { tier: 'VIP', ticketIds: [seat.id] }, `load-seat-${i}`)),
);
const seatLatencies = seatResults.map((r) => r.ms);
const seatWon = seatResults.filter((r) => r.booking);
console.log(`  ${seatWon.length} got it, ${seatResults.filter((r) => r.status === 409).length} told it was taken`);
console.log(
  `  latency p50 ${percentile(seatLatencies, 50).toFixed(0)} ms, p95 ${percentile(seatLatencies, 95).toFixed(0)} ms`,
);

// 3. Retries: one buyer sends the same request many times at once (double click, network retry).
console.log(
  `\nRetries: ${plenty.event.name}, ${plenty.tier.code}. One buyer sends the same request ${DUPLICATE_RETRIES} times at once.`,
);
const key = randomUUID();
const retries = await Promise.all(
  Array.from({ length: DUPLICATE_RETRIES }, () =>
    book(plenty.event.id, { tier: plenty.tier.code, quantity: 1 }, 'load-retrier', key),
  ),
);
const retryIds = new Set(retries.map((r) => r.booking?.id));
console.log(`  ${retries.filter((r) => r.status === 201).length} answered 201, ${retryIds.size} distinct booking(s)`);

const checks: [string, boolean][] = [
  ['No ticket was given to two bookings', new Set(tickets).size === tickets.length],
  ['Never sold more than was available', tickets.length <= before],
  ['Tickets booked = tickets that left the pool', tickets.length === before - after],
  ['Every race request got 201 or 409', count(201) + count(409) === results.length],
  [
    'Exactly one buyer got the contested seat',
    seatWon.length === 1 && seatResults.every((r) => [201, 409].includes(r.status)),
  ],
  ['Same Idempotency-Key gave one booking', retries.every((r) => r.status === 201) && retryIds.size === 1],
];
console.log('');
for (const [name, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);

const created = [...won, ...seatWon, retries.find((r) => r.booking)].filter((r) => r !== undefined);
await Promise.all(
  created.map((r) =>
    fetch(`${API_URL}/bookings/${r.booking!.id}`, { method: 'DELETE', headers: { 'x-user-id': r.userId } }),
  ),
);
console.log(`\nCancelled the ${created.length} test bookings, so the tickets are free again.`);

process.exitCode = checks.every(([, ok]) => ok) ? 0 : 1;
