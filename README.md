# Concert Ticket Booking

A small ticket booking app for concerts with three tiers: VIP ($100), Front Row ($50) and General
Admission ($10). The main goal is that two people can never book the same ticket.

- Frontend: React, TypeScript, Vite, TanStack Query
- Backend: Node.js, TypeScript, Fastify
- Database: PostgreSQL

## Run it

You need Docker.

```bash
docker compose up -d --build
```

- App: http://localhost:8080
- API docs (Swagger): http://localhost:3000/docs
- Step-by-step API scenarios with `curl`: [docs/api-guide.md](docs/api-guide.md)

To start again with fresh demo data, press **Reset demo data** at the bottom of any page. It deletes
all bookings and restores the concerts. It calls `POST /api/demo/reset`, which only exists when the
API runs with `DEMO_RESET=true`. docker-compose and `.env.example` turn it on for local testing; it
is off by default. It deletes every user's bookings, so it must never be on in a real deployment.

To see the race yourself, open the same concert in two browser tabs, pick a different user in each
header, choose the same VIP seat in both and press **Reserve** at the same
time. One window gets the seat, the other is told it was just taken.

## What was asked and where it is

| Requirement                       | Where                                                                            |
| --------------------------------- | -------------------------------------------------------------------------------- |
| View all available tickets        | Event page, "All available tickets" (per tier, paged)                            |
| Quantity left per tier            | "40 left", "Only 3 left" and "Sold out" on each tier, refreshed every 5 seconds  |
| Book 1 or more tickets per tier   | Pick seats (VIP, Front Row) or a quantity; `POST /api/bookings`                  |
| No double-booking                 | [Below](#how-double-booking-is-prevented), with tests and a load test            |
| Global users, prices in USD       | Prices in USD; concert time in the venue's time zone and in the user's own       |
| Availability, scale, p95 < 500 ms | [Scaling and availability](#scaling-and-availability)                            |
| Simulated payment, no auth        | Pay or decline buttons at checkout; demo user picked in the header (`X-User-Id`) |

## How double-booking is prevented

Postgres is the only place that decides who owns a ticket. Every ticket is its own row, and a
booking claims tickets with a single `UPDATE` that locks those rows. There is no check-then-write in
the application and no second copy of inventory in Redis or memory.

The flow:

```
POST   /api/bookings          hold the tickets for 5 minutes (one transaction, all tiers or none)
POST   /api/bookings/:id/pay  record a pending payment, call the provider (no transaction open),
                              then confirm if the hold is still ours, otherwise refund
DELETE /api/bookings/:id      cancel and release the hold
```

For each tier the buyer either picks seats or asks for a quantity. General Admission is standing
room, so it is quantity only.

**Best available** ([`holdTickets`](backend/src/modules/bookings/bookings.repository.ts)):

```sql
WITH picked AS (
  SELECT id FROM tickets
  WHERE tier_id = $1
    AND (status = 'AVAILABLE' OR (status = 'HELD' AND hold_expires_at < now()))
  ORDER BY id
  LIMIT $2
  FOR UPDATE SKIP LOCKED
)
UPDATE tickets t SET status = 'HELD', booking_id = $3, hold_expires_at = $4
FROM picked WHERE t.id = picked.id
RETURNING t.id
```

`FOR UPDATE` locks the rows until commit, so no one else can take them. `SKIP LOCKED` makes other
buyers take the next free rows instead of waiting. If fewer rows come back than asked for, the API
returns `409 INSUFFICIENT_INVENTORY` and the transaction rolls back.

**Chosen seats** ([`holdChosenTickets`](backend/src/modules/bookings/bookings.repository.ts)) use the
same query with `WHERE id = ANY($ids)` and no `SKIP LOCKED`. The buyer wants that exact seat, so if
someone else is in the middle of taking it we wait for their transaction (a few milliseconds) and
Postgres re-checks the row. One buyer gets it, the other gets `409 SEAT_UNAVAILABLE` with the taken
seat ids. Rows are locked in id order, so buyers with overlapping seats cannot deadlock.

The rest of the protection:

- `tickets.booking_id` is one column, so a ticket has at most one owner. CHECK constraints keep
  `status`, `booking_id` and `hold_expires_at` consistent
  ([001_initial_schema.sql](backend/src/db/migrations/001_initial_schema.sql)).
- A booking with several tiers is one transaction. If one tier is short, the tiers already held roll
  back too. Tiers are processed in a fixed order, so two bookings never lock them in opposite order.
- Holds expire on the database clock, so every API server agrees. An expired hold can be claimed by
  someone else. Before confirming a payment the server locks the booking and its tickets and checks
  they are still held by it; if not, the payment is refunded. A job also expires old holds every
  30 seconds, but correctness does not depend on it.
- The payment provider is never called inside a transaction, so no locks are held while waiting on
  it. A partial unique index allows only one active payment per booking, so a double click on "Pay"
  charges once.
- `POST /api/bookings` needs an `Idempotency-Key`. The key is inserted first, in the same
  transaction, so a retried or duplicate request returns the same booking instead of a new one.

The isolation level is Postgres's default, READ COMMITTED. Row locks give the guarantee, so
SERIALIZABLE and its retry loops are not needed.

### Why not Redis

A Redis lock can expire while its holder is paused (GC, network), and then two servers both think
they own the ticket. Making that safe needs a check in the database anyway, and it adds a second
copy of inventory that can drift after a crash. Other options I considered:

- A counter column (`available = available - n`) is correct, but every buyer of a tier updates the
  same row and waits in line, and it cannot tell you which seat you got.
- Optimistic locking (version column and retry) is correct, but under a rush most attempts conflict
  and retry, which is wasted work at the worst moment.
- SERIALIZABLE isolation is correct, but needs retry loops that spike under contention.

Redis is still useful at scale around the database, for caching, rate limiting and a waiting room,
just not for deciding who gets a ticket.

### Tests that prove it

The backend tests run against a real Postgres ([backend/tests](backend/tests)). Among them:

- 100 parallel buyers for the last ticket: exactly one gets it
- 50 buyers pick the same seat at once: exactly one gets it
- 40 buyers pick overlapping seats in random order: no shared seat, no deadlock
- 200 buyers ask for more tickets than exist: no overselling
- the same request retried 10 times in parallel: one booking
- "Pay" clicked several times at once: one charge
- an expired hold taken by another buyer: the first buyer can no longer pay

If you remove `FOR UPDATE SKIP LOCKED` from `holdTickets`, or `FOR UPDATE` from `holdChosenTickets`,
these tests fail.

`npm run load:race -w backend` runs the same races over HTTP against the Docker stack. On a laptop
with one API process:

| Scenario                               | Result                                            |
| -------------------------------------- | ------------------------------------------------- |
| 300 buyers for the last 3 VIP tickets  | 3 booked, 297 sold out, no duplicates, p95 258 ms |
| 300 buyers click the same seat         | 1 booked, 299 told it was taken, p95 124 ms       |
| 1,000 buyers at the same moment        | 3 booked, no duplicates, p95 1,463 ms             |
| The same request sent 20 times at once | one booking                                       |

The 1,000-buyer p95 is mostly requests waiting for one of 20 database connections, not database
work. That is why the scaling plan below adds API instances and a waiting room.

## Scaling and availability

This part is design only; none of it is built in this repo.

**~1M daily users, ~50K concurrent.** At about 20 requests per user that is ~230 requests per second
on average, with 10-50x peaks when a big show goes on sale. Most traffic is reads.

- The API is stateless (user id and idempotency key come with each request), so it scales out
  behind a load balancer with autoscaling.
- Event pages go through a CDN, and availability counts are cached for a few seconds or read from
  replicas. A slightly stale count is fine because the booking transaction decides.
- PgBouncer in front of Postgres so thousands of API connections share a few hundred database ones.
- A waiting room for hot on-sales admits buyers at the rate the booking path can handle. This keeps
  latency stable and is fairer than random errors.
- A booking only touches one event, so if one primary is not enough, inventory can be sharded by
  `event_id` with no cross-shard transactions.

**99.99% availability (about 52 minutes of downtime a year).**

- API instances in at least three availability zones; managed Postgres with a synchronous standby
  and automatic failover.
- Idempotency keys make it safe for clients to retry a booking that timed out during a failover.
- Rolling deploys, and migrations done in expand-then-contract steps.
- If the database is down, browsing still works from the CDN and booking says "try again". If the
  payment provider is down, holds stay and a circuit breaker stops the calls piling up.
- For global users, static content is served from the edge. Each event's inventory has one home
  region, with a standby region for regional outages.
- Alerts on error rate and p95, plus a synthetic check that books end to end.

**Booking p95 under 500 ms.** Reserving is one short transaction (4 queries plus 2 per tier) with
no external calls; payment is a separate request. Best-available buyers never wait on each other,
and a chosen seat waits only for the one transaction holding it. Pool sizing and the waiting room
keep the number of bookings in flight bounded, which is what keeps p95 flat. A user far from the
event's region adds up to ~200 ms of network time, which still fits.

## Trade-offs

- With best available, "sold out" can show a moment early: if the last tickets are locked by a
  transaction that later rolls back, the next buyer still gets a 409. It never oversells.
- Buyers of the same chosen seat wait in line for that row, for a few milliseconds each.
- An abandoned checkout holds tickets for up to 5 minutes (`HOLD_MINUTES`).
- A row per ticket uses more storage than a counter, but gives real seats.
- Payment recovery is minimal. A refund after a lost hold is tried once (`TODO(prod)` in the code),
  and if the API crashes while a payment is in flight, the payment stays `PENDING`: the user cannot
  retry and the hold expires. Production needs a reconciliation job that asks the payment provider
  what happened to each stuck payment, then confirms the booking or refunds it.
- Idempotency keys are kept forever here; production would expire them after about a day.
- Users are mocked with an `X-User-Id` header because the task says no auth.

## API

Full reference with examples at http://localhost:3000/docs.

| Method   | Path                            | Purpose                                                  |
| -------- | ------------------------------- | -------------------------------------------------------- |
| `GET`    | `/api/events`                   | Upcoming concerts                                        |
| `GET`    | `/api/events/{eventId}`         | Tiers, prices and tickets left                           |
| `GET`    | `/api/events/{eventId}/tickets` | Available tickets (`?tier=VIP&limit=50&cursor=…`)        |
| `POST`   | `/api/bookings`                 | Hold tickets: `quantity` or `ticketIds` per tier         |
| `POST`   | `/api/bookings/{bookingId}/pay` | Simulated payment, `{"outcome": "SUCCESS" \| "FAILURE"}` |
| `DELETE` | `/api/bookings/{bookingId}`     | Cancel and release the hold                              |
| `GET`    | `/api/bookings/{bookingId}`     | Booking status and tickets                               |
| `POST`   | `/api/demo/reset`               | Delete all bookings and restore the demo data (testing)  |

Prices are in US cents and times in UTC. Booking endpoints need an `X-User-Id` header, and
`POST /api/bookings` also needs an `Idempotency-Key`.

## Develop locally

You need Node.js 24 and Docker.

```bash
npm install
docker compose up -d postgres
npm run db:migrate && npm run db:seed

npm run dev:backend      # http://localhost:3000
npm run dev:frontend     # http://localhost:5173, proxies /api to the backend
```

Other commands:

- `npm test`: backend tests (real Postgres, `tickets_test` database) and frontend tests
- `npm run lint`, `npm run format`, `npm run typecheck`
- `npm run load:race -w backend`: the load test above (`API_URL` and `BUYERS` can be set)
- `npm run api:types -w frontend`: regenerate the frontend API types from the backend's OpenAPI spec

Frontend tests use Testing Library with MSW for the API. CI
([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs lint, format check, typecheck, both test
suites and the Docker builds on every pull request, and on `main` pushes the images to GitHub
Container Registry.

## Project layout

```
backend/src/db/          SQL migrations, seed data, connection pool
backend/src/modules/     events, bookings (routes → service → repository), payments (simulated)
backend/src/scripts/     load test
backend/tests/           API and concurrency tests
frontend/src/api/        typed API client and queries
frontend/src/pages/      events list, event page, checkout
frontend/src/components/ UI components (CSS Modules)
docs/api-guide.md        manual API scenarios
```

## Demo data

The seed creates 9 made-up concerts in real cities, with some tickets already sold so the low-stock
and sold-out states show. Event photos are from [Unsplash](https://unsplash.com/license).
