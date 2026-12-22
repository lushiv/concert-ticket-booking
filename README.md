# concert-ticket-booking

Concert ticket booking with three tiers (VIP $100, Front Row $50, General Admission $10).
React + TypeScript frontend, Node.js + TypeScript (Fastify) backend, PostgreSQL.

The main focus is **no double-booking under race conditions**: see [How double-booking is prevented](#how-double-booking-is-prevented).

## Run everything

Requires Docker.

```bash
docker compose up -d --build
```

| What                      | URL                                    |
| ------------------------- | -------------------------------------- |
| Web app                   | http://localhost:8080                  |
| API                       | http://localhost:3000/api              |
| API docs (Swagger)        | http://localhost:3000/docs             |
| Manual API test scenarios | [docs/api-guide.md](docs/api-guide.md) |

Reset to fresh demo data with `docker compose down -v && docker compose up -d --build`.

**Try the race yourself:** with the app running, `npm run load:race -w backend` sends 300 parallel
bookings for the scarcest tier, checks that nothing was double-booked, then cancels its bookings.

## How double-booking is prevented

**PostgreSQL is the only source of truth for inventory.** Every ticket is a row, and a ticket is
claimed by one atomic `UPDATE` that locks the row. There is no Redis lock, no in-memory counter
and no check-then-write in application code, so there is nothing that can get out of sync with the database.

### The booking flow

```
POST   /api/bookings          one transaction: hold N tickets per tier for 5 minutes (all tiers or none)
POST   /api/bookings/:id/pay  tx 1: record a PENDING payment
                              call the payment provider (no transaction open, no locks held)
                              tx 2: hold still valid? -> tickets SOLD, booking CONFIRMED; otherwise refund
DELETE /api/bookings/:id      release the hold
```

### The layers of protection

1. **One row per ticket, one owner.** `tickets.booking_id` is a single column, so a ticket can
   belong to only one booking. CHECK constraints tie `status` to `booking_id` and `hold_expires_at`,
   so even a bug cannot produce a sold ticket without an owner
   ([001_initial_schema.sql](backend/src/db/migrations/001_initial_schema.sql)).

2. **Atomic claim with `FOR UPDATE SKIP LOCKED`**
   ([bookings.repository.ts `holdTickets`](backend/src/modules/bookings/bookings.repository.ts)):

   ```sql
   WITH picked AS (
     SELECT id FROM tickets
     WHERE tier_id = $1
       AND (status = 'AVAILABLE' OR (status = 'HELD' AND hold_expires_at < now()))
     ORDER BY id
     LIMIT $2
     FOR UPDATE SKIP LOCKED      -- lock the rows we pick; skip rows another buyer is locking
   )
   UPDATE tickets t SET status = 'HELD', booking_id = $3, hold_expires_at = $4
   FROM picked WHERE t.id = picked.id
   RETURNING t.id
   ```

   Two buyers can never lock the same row. A buyer who arrives while others are mid-transaction
   does not wait for them: they get the next free tickets. If fewer rows come back than requested,
   the server returns `409 INSUFFICIENT_INVENTORY` and the transaction rolls back.

3. **All tiers or none.** A booking for VIP + GA runs in one transaction. If GA is short, the VIP
   tickets already held roll back too. Tiers are always processed in the same sorted order, so two
   bookings never lock tiers in opposite order (no deadlocks).

4. **Holds expire on the database clock.** `expires_at` is set with the database's `now()`, so all
   API servers agree. An expired hold is free to be claimed by the query above. Before confirming a
   payment, the server locks the booking and its tickets and checks they are still held by it; if a
   hold was lost while the user paid, the booking is not confirmed and the payment is refunded.
   A background job also expires unpaid bookings every 30 seconds, but correctness does not depend on it.

5. **Payment never runs inside a transaction.** Calling a slow provider while holding row locks
   would block other buyers. A partial unique index (`payments_one_active_per_booking_idx`) means two
   parallel "pay" clicks cannot both charge, and a row lock on the booking serializes pay, cancel
   and expiry for the same booking.

6. **Idempotent create.** `POST /api/bookings` requires an `Idempotency-Key` header. The key's
   primary key `(user_id, key)` is inserted first in the same transaction: a parallel duplicate waits
   on that insert, then returns the same booking (`Idempotent-Replayed: true`). The same key with a
   different body returns `422`. A double click or a network retry never creates a second booking.

The isolation level is Postgres's default READ COMMITTED: row locks give the guarantee, so
SERIALIZABLE (and its retry loops) is not needed.

### Why not Redis or another approach

| Approach                                        | Why not                                                                                                                                                                                                                                  |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Redis lock (`SET NX` / Redlock)                 | A lock can expire while the holder is paused (GC, network), and two servers then both think they own it. Making it safe needs a fencing check in the database anyway. It also adds a second copy of inventory that can drift after a crash. |
| Counter column (`available = available - n`)    | Correct, but every buyer of a tier updates the same row, so they queue behind each other. It also cannot say which seat you got.                                                                                                          |
| Optimistic locking (`version` column + retry)   | Correct, but under a rush most attempts conflict and retry, which wastes work exactly when load is highest.                                                                                                                              |
| SERIALIZABLE isolation                          | Correct, but needs retry loops for serialization failures, which spike under contention.                                                                                                                                                  |
| **Row per ticket + `FOR UPDATE SKIP LOCKED`**   | Correct, parallel buyers do not block each other, and every ticket has a real seat label. Postgres is already the system of record, so there is one less system to run.                                                                  |

Redis is still useful at scale, but **around** the database, not as the judge of who gets a ticket:
caching event pages and availability counts, rate limiting, and waiting-room tokens (see below).

### Proof

Automated tests run against a real Postgres ([backend/tests](backend/tests)):

- sells the last ticket to exactly one of 100 parallel buyers
- never oversells when 200 buyers ask for more tickets than exist
- creates one booking when the same request is retried 10 times in parallel
- charges once when "pay" is clicked several times at the same moment
- is all-or-nothing across tiers; an expired hold can be taken by another buyer, and the first
  buyer can then no longer confirm

Removing `FOR UPDATE SKIP LOCKED` from `holdTickets` makes the oversell tests fail.

Load test against the Docker stack (`npm run load:race -w backend`, one API process, laptop):

| Scenario                                    | Result                                                          |
| ------------------------------------------- | --------------------------------------------------------------- |
| 300 buyers race for the last 3 VIP tickets  | 3 booked, 297 told sold out, 0 duplicates; p95 319 ms           |
| 1,000 buyers in the same instant            | 3 booked, 997 told sold out, 0 duplicates; p95 1,463 ms         |
| Same request sent 20 times at once          | one booking, all 20 answered with it                            |

The 1,000-buyer number is one Node process with 20 database connections receiving 1,000 requests in
the same millisecond: most of that time is waiting for a free connection, not database work. This is
why the scale design below adds more API instances and a waiting room for hot on-sales.

## Designing for scale: ~1M daily users, ~50K concurrent

Rough numbers: 1M daily users at ~20 requests each is ~230 requests/s on average, with peaks of
10-50x when a big show goes on sale. Most traffic is **reads** (browsing, checking availability).
Bookings are a small share, but they arrive in bursts on the same few tiers.

- **Stateless API, scaled out.** The API keeps no session state (user id and idempotency key come
  with each request), so any instance can serve any request. Run many instances behind a load
  balancer and autoscale on CPU and p95 latency.
- **Reads off the primary database.** Event pages go through a CDN. Availability counts are cached
  for a few seconds (Redis) or read from replicas. A count that is a few seconds stale is fine,
  because the booking transaction is what decides.
- **Connection pooling.** PgBouncer in transaction mode in front of Postgres, so thousands of API
  connections share a few hundred database connections.
- **Waiting room for hot on-sales.** When 50K people click "Buy" in the same minute, a queue admits
  them at the rate the booking path can handle (as Ticketmaster and others do). This keeps the
  database and p95 latency stable and is fairer to users than random errors.
- **Short transactions.** A hold is one transaction with a handful of indexed queries and no external
  calls. `SKIP LOCKED` means buyers do not wait on each other, so throughput grows with the number of
  free tickets rather than collapsing on one hot row.
- **Partition by event when one primary is not enough.** A booking only touches one event, so
  inventory can be sharded by `event_id` with no cross-shard transactions.

## Availability: 99.99% (about 52 minutes of downtime a year)

- **No single point of failure in one region.** API instances in at least three availability zones
  behind a load balancer that uses `/health` and `/ready`. Postgres as a managed Multi-AZ cluster with
  a synchronous standby and automatic failover in well under a minute.
- **Safe retries.** Idempotency keys mean a client can safely retry a booking that timed out during a
  failover; it gets the original booking back, not a second one.
- **Zero-downtime deploys.** Rolling or blue-green deploys; database migrations follow
  expand-then-contract so old and new code both work during a deploy.
- **Degrade, do not fail.** If the database is unreachable, browsing still works from the CDN and
  cache, and booking returns a clear "try again". If the payment provider is down, holds stay in place
  and a circuit breaker stops piling up calls.
- **Global users.** Static content and event pages are served from the edge near each user. Each
  event's inventory has one home region that takes its writes, so there is still one source of truth;
  a standby region can take over in a regional outage (active-passive).
- **Know when it breaks.** SLOs and alerts on error rate and p95 per endpoint, plus synthetic checks
  that run a booking end to end.

## Performance: booking p95 under 500 ms

- **What the booking request does:** one transaction with a few short indexed queries (4, plus 2 per tier). The payment is a
  separate request, so provider latency never counts against booking latency.
- **No waiting on other buyers:** `SKIP LOCKED` skips rows other transactions hold instead of
  queueing behind them; the only shared lock is the idempotency key, and it is per user.
- **Bounded concurrency:** pool sizing, PgBouncer and the waiting room keep the number of bookings in
  flight within what the database handles, which is what keeps p95 flat (compare the 300-buyer and
  1,000-buyer runs above).
- **Network distance:** a user far from the event's home region adds up to ~150-200 ms of round
  trip, which still fits in the budget; the rest of the page is served from the edge.
- **Measured, not assumed:** the load test above reports p50 and p95, and production would track
  booking p95 as an SLO.

## Trade-offs and limitations

- **"Sold out" can show slightly early.** If the last tickets are locked by a buyer whose transaction
  is still running, `SKIP LOCKED` skips them and the next buyer gets a 409, even if that transaction
  then rolls back. It never oversells; the user can retry a moment later.
- **Abandoned checkouts hold seats for up to 5 minutes** (`HOLD_MINUTES`). This is the usual hold
  time trade-off between buyer comfort and inventory going back on sale.
- **One row per ticket** uses more storage than a counter (millions of small rows is fine for
  Postgres) and gives real seat labels.
- **Refunds after a lost hold** are attempted once; production needs a reconciliation job that
  retries failed refunds (marked `TODO(prod)` in the code).
- **Idempotency keys are kept forever** here; production would expire them after ~24 hours.
- **Users are mocked** with an `X-User-Id` header, as the assignment says no auth. A real system takes
  the user from a verified token.
- **Payments are simulated,** and there is no rate limiting, caching layer or waiting room in this
  repo: those are described above, not built.

## Develop locally

Requires Node.js 24 and Docker.

```bash
npm install
docker compose up -d postgres
npm run db:migrate && npm run db:seed

npm run dev:backend      # http://localhost:3000
npm run dev:frontend     # http://localhost:5173 (proxies /api to the backend)
```

| Command                          | What it does                                                               |
| -------------------------------- | -------------------------------------------------------------------------- |
| `npm test`                       | Backend tests (real Postgres, `tickets_test` database) and frontend tests |
| `npm run lint`                   | ESLint for both packages                                                   |
| `npm run format`                 | Prettier                                                                   |
| `npm run typecheck`              | TypeScript for both packages                                               |
| `npm run load:race -w backend`   | Double-booking load test against a running API (`API_URL`, `BUYERS`)       |
| `npm run api:types -w frontend`  | Regenerate frontend API types from the running backend's OpenAPI spec      |

## CI/CD

[.github/workflows/ci.yml](.github/workflows/ci.yml) runs on every pull request and on `main`:
lint, format check, typecheck, backend tests against a real Postgres, frontend tests and build, then Docker images.
On `main` the images are pushed to GitHub Container Registry (`ghcr.io/<owner>/concert-ticket-booking-backend|frontend`).

## Demo data

The seed creates 9 fictional concerts in real cities, with some tickets already sold so the
low-stock and sold-out states show up. Demo users are picked from the header (no auth, as the
assignment asks). Event photos are from [Unsplash](https://unsplash.com/license) and are free to use.
