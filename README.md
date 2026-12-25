# Concert Ticket Booking

A small ticket booking app for concerts with three tiers: VIP ($100), Front Row ($50) and General
Admission ($10). The main goal is that two people can never book the same ticket.

[![Watch the demo video](docs/images/demo-video.jpg)](https://drive.google.com/file/d/1ctqpdMLyEc09jPeq31uBfYEOrs6iOl8s/view?usp=sharing)

**[Watch the demo video](https://drive.google.com/file/d/1ctqpdMLyEc09jPeq31uBfYEOrs6iOl8s/view?usp=sharing)**:
the whole app, then two users booking the same seat and the last tickets at the same moment.

- Frontend: React, TypeScript, Vite, TanStack Query
- Backend: Node.js, TypeScript, Fastify
- Database: PostgreSQL

```mermaid
flowchart LR
  B["Browser<br/>React app"] -->|"page + /api"| N["nginx<br/>serves the app,<br/>proxies /api"]
  N -->|"/api"| A["API<br/>Node.js + Fastify"]
  A -->|"SQL with row locks"| D[("PostgreSQL<br/>the only source of truth<br/>for tickets")]
  A -.->|"simulated"| P["Payment provider"]
  A -.->|"every 30 s:<br/>expire old holds"| D
```

## Run it

You need Docker.

```bash
docker compose up -d --build
```

- App: http://localhost:8080
- API docs (Swagger): http://localhost:3000/docs
- Test it by hand in the browser, step by step: [docs/browser-test-guide.md](docs/browser-test-guide.md)
- The same scenarios through the API with `curl`: [docs/api-guide.md](docs/api-guide.md)

To start again with fresh demo data, press **Reset demo data** at the bottom of any page. It deletes
all bookings and restores the concerts. It calls `POST /api/demo/reset`, which only exists when the
API runs with `DEMO_RESET=true`. docker-compose and `.env.example` turn it on for local testing; it
is off by default. It deletes every user's bookings, so it must never be on in a real deployment.

If port 5432 is already used on your machine, start with `POSTGRES_PORT=5433 docker compose up -d --build`.
The app does not need that port; it is only published for local development and tests.

To see the race yourself, open the same concert in two browser tabs, pick a different user in each
header, choose the same VIP seat in both and press **Reserve tickets** in both. One tab gets the
seat, the other is told it was just taken. The [browser test guide](docs/browser-test-guide.md) has
this and every other case.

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
| Trade-offs and decisions          | [Decisions and trade-offs](#decisions-and-trade-offs)                            |

## How double-booking is prevented

### The problem

The simple way to book a seat is: check that it is free, then mark it as yours. With two buyers at
the same moment, both checks can run before either write:

```
Emma:   is VIP-0041 free?  -> yes
Aarav:  is VIP-0041 free?  -> yes
Emma:   mark VIP-0041 as Emma's
Aarav:  mark VIP-0041 as Aarav's      <- the same seat is sold twice
```

This only needs two clicks a few milliseconds apart, and when a big show goes on sale it happens all
the time. The same kind of gap causes other bugs: a double click creating two bookings, two "Pay"
clicks charging twice, or someone paying for a hold that has already run out.

### The fix

**Check and claim in one step, inside the database, with a row lock.** Every ticket is a row in
Postgres. A booking takes tickets with one `UPDATE` that only matches free rows and locks them. While
one buyer's transaction holds a row, no one else can take it, and the "is it free?" check and the
"it is mine" write can never be split apart. Postgres is the only place that decides who owns a
ticket: there is no check in application code and no second copy of the inventory.

The same race as above, with the fix:

```mermaid
sequenceDiagram
  participant E as Emma
  participant A as Aarav
  participant DB as PostgreSQL
  E->>DB: UPDATE VIP-0041 to HELD if it is free (locks the row)
  A->>DB: UPDATE VIP-0041 to HELD if it is free
  Note over A,DB: Row is locked by Emma, so Aarav's update waits
  DB-->>E: 1 row updated, the seat is Emma's
  Note over A,DB: Emma commits, the lock is released,<br/>Postgres re-checks the row: no longer free
  DB-->>A: 0 rows updated
  A->>A: 409 SEAT_UNAVAILABLE "VIP-0041 was just taken"
```

### Why this way

- **It is correct by construction.** The database does the check and the write together, so there
  is no gap for a race, no matter how many API servers run.
- **No extra system.** Postgres already stores the tickets. Adding Redis or a queue to decide who
  gets a ticket would add a second copy of the truth that can disagree with the first.
- **Buyers do not block each other.** One row per ticket means two people buying different seats
  never wait for each other. Only two people after the very same seat wait, for a few milliseconds.
- **Real seats.** Because every ticket is a row, buyers can pick exact seats, and best-available
  buyers get real seat numbers too.
- **Fast.** A booking is one short transaction, well under the 500 ms target (numbers below).

### Other ways it could be done

| Approach                                       | How it works                                       | Why not here                                                                                     |
| ---------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Check in code, then write                      | `SELECT` free seats, then `UPDATE` them            | The race above. Wrong.                                                                           |
| Redis lock (`SET NX`, Redlock)                 | Lock the seat in Redis, then write to the database | A lock can expire while its holder is paused (GC, network), and then two servers both own the seat. Making it safe needs a database check anyway. |
| Counter column (`available = available - n`)   | One row per tier with a count                      | Correct, but every buyer of a tier updates the same row and waits in line, and you cannot know which seat you got. |
| Optimistic locking (version column + retry)    | Write only if nobody changed the row; else retry   | Correct, but during a rush most attempts fail and retry, wasting work when load is highest.      |
| SERIALIZABLE isolation                         | Postgres aborts transactions that conflict         | Correct, but needs retry loops, and conflicts spike under load.                                  |
| A single queue that processes bookings in order | One worker handles one booking at a time          | Correct, but slower and one more system to run. A waiting room in front of the booking API gives the same calm at scale (see below). |
| **Row per ticket + row locks (chosen)**        | Lock and claim the rows in one `UPDATE`            | Correct, no retries, no extra system, buyers of different seats never wait.                      |

Redis is still useful at scale, around the database: caching pages and counts, rate limiting and a
waiting room. It just should not decide who gets a ticket.

### How it works in the code

The flow:

```
POST   /api/bookings          hold the tickets for 5 minutes (one transaction, all tiers or none)
POST   /api/bookings/:id/pay  record a pending payment, call the provider (no transaction open),
                              then confirm if the hold is still ours, otherwise refund
DELETE /api/bookings/:id      cancel and release the hold
```

A booking's life:

```mermaid
flowchart LR
  R(["Reserve"]) --> P["PENDING_PAYMENT<br/>tickets HELD for 5 min<br/>(a declined payment can be retried)"]
  P -->|"payment OK,<br/>hold still ours"| C["CONFIRMED<br/>tickets SOLD"]
  P -->|"user cancels"| X["CANCELLED<br/>tickets back on sale"]
  P -->|"5 minutes pass"| E["EXPIRED<br/>tickets back on sale,<br/>any payment refunded"]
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

The other gaps from [the problem](#the-problem) are closed the same way:

- **A ticket has one owner.** `tickets.booking_id` is a single column, and CHECK constraints keep
  `status`, `booking_id` and `hold_expires_at` consistent
  ([001_initial_schema.sql](backend/src/db/migrations/001_initial_schema.sql)).
- **All tiers or none.** A booking with several tiers is one transaction. If one tier is short, the
  tiers already held roll back too. Tiers are locked in a fixed order, so two bookings never deadlock.
- **Double click on Reserve.** `POST /api/bookings` needs an `Idempotency-Key`. The key is saved
  first, in the same transaction, so a repeated request returns the same booking instead of a new one.
- **Double click on Pay.** A partial unique index allows only one active payment per booking, so it
  charges once. The payment provider is called outside any transaction, so no locks are held while
  waiting on it.
- **Paying for an expired hold.** Holds expire on the database clock, so every server agrees. Before
  confirming, the server locks the booking and its tickets and checks they are still its own; if not,
  the payment is refunded. A job also clears old holds every 30 seconds, but correctness does not
  depend on it.

The isolation level is Postgres's default, READ COMMITTED. The row locks give the guarantee, so
SERIALIZABLE is not needed.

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

`npm run load:race -w backend` runs the same races over HTTP against the Docker stack, with one API
process on a laptop. The correctness results were the same in every run; the timings vary between
runs and machines, so they are shown as the range seen across several runs:

| Scenario                               | Result (every run)                  | p95 across runs  |
| -------------------------------------- | ----------------------------------- | ---------------- |
| 300 buyers for the last 3 VIP tickets  | 3 tickets booked, no duplicates     | 258 - 602 ms     |
| 300 buyers click the same seat         | 1 got it, 299 told it was taken     | 124 - 295 ms     |
| 1,000 buyers for the last 3 VIP tickets | 3 tickets booked, no duplicates    | 506 - 1,463 ms   |
| 1,000 buyers click the same seat       | 1 got it, 999 told it was taken     | 293 - 670 ms     |
| The same request sent 20 times at once | one booking                         |                  |

These are extreme bursts: hundreds of requests arriving in the same instant at one process with 20
database connections. Most of that time is waiting for a free connection, not database work, so a
single process can go over 500 ms. The scaling plan below keeps the number of bookings in flight
bounded (more API instances, PgBouncer and a waiting room), which is what the 500 ms target relies on.

## Scaling and availability

This part is design only; none of it is built in this repo.

```mermaid
flowchart LR
  U["Users worldwide"] --> CDN["CDN<br/>app, images,<br/>event pages"]
  U --> WR["Waiting room<br/>only for hot on-sales"]
  WR --> LB["Load balancer"]
  CDN --> LB
  LB --> API1["API"] & API2["API"] & API3["API"]
  API1 & API2 & API3 --> C["Redis cache<br/>counts, a few seconds old"]
  API1 & API2 & API3 --> PGB["PgBouncer"]
  PGB --> PRI[("Postgres primary<br/>all bookings")]
  PRI -->|"sync"| STB[("Standby<br/>other zone, auto failover")]
  PRI -->|"async"| REP[("Read replicas<br/>browsing")]
```

The API servers sit in three availability zones. Only the booking transaction touches the primary;
everything else can be served from the CDN, the cache or replicas.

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
- The API survives a database restart or failover: a dropped connection is logged and replaced
  instead of crashing the process, and containers restart on their own. This part is built, and
  tested with `docker compose restart postgres`.
- The checkout timer counts down from the server's `secondsLeft`, not the device clock, so users
  with a wrong clock are not locked out of paying.
- Rolling deploys, and migrations done in expand-then-contract steps.
- If the database is down, browsing still works from the CDN and booking says "try again". If the
  payment provider is down, holds stay and a circuit breaker stops the calls piling up.
- For global users, static content is served from the edge. Each event's inventory has one home
  region, with a standby region for regional outages.
- Alerts on error rate and p95, plus a synthetic check that books end to end.

**Booking p95 under 500 ms.** Reserving is one short transaction (4 queries plus 2 per tier) with
no external calls; payment is a separate request. Best-available buyers never wait on each other,
and a chosen seat waits only for the one transaction holding it. Pool sizing and the waiting room
keep the number of bookings in flight bounded, which is what keeps p95 flat (the load test above
shows what happens without that). A user far from the
event's region adds up to ~200 ms of network time, which still fits.

## Decisions and trade-offs

The main decisions, in one place:

| Decision                                      | Why                                                                 | What it costs                                                |
| --------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------ |
| Postgres row locks decide who gets a ticket   | Check and claim are one step, so a race is impossible; no extra system | Every booking goes through the primary database          |
| One row per ticket                            | Real seat numbers; buyers of different seats never block each other | More rows than a counter (millions is fine for Postgres)     |
| `SKIP LOCKED` for best available              | Buyers do not wait for each other                                   | "Sold out" can show a moment early (never oversells)         |
| Plain `FOR UPDATE` for chosen seats           | The answer "this seat is taken" is always true                      | Buyers of the very same seat wait a few milliseconds         |
| 5-minute hold before payment                  | Nobody can take your seat while you pay                             | Abandoned checkouts block seats for up to 5 minutes          |
| Payment outside the transaction               | No locks held while waiting on a slow provider                      | Needs a check after payment, and a refund if the hold was lost |
| Idempotency key on every booking              | Double clicks and retries never create two bookings                 | One extra table and header                                   |
| READ COMMITTED, not SERIALIZABLE              | Row locks are enough; no retry loops                                | The locking has to be written carefully (and is tested)      |
| Raw SQL, no ORM                               | The locking query is the core of the task; it should be exact and visible | More SQL to write for simple queries                    |
| Counts refresh every 5 seconds (polling)      | Simple and cacheable; the booking transaction decides anyway        | Counts can be up to 5 seconds old on screen                  |

Other limits to know about:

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
docs/                    browser test guide and curl API guide
```

## Demo data

The seed creates 9 made-up concerts in real cities, with some tickets already sold so the low-stock
and sold-out states show. Event photos are from [Unsplash](https://unsplash.com/license).
