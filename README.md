# concert-ticket-booking

Production-oriented concert ticket booking system with concurrency-safe inventory management, idempotent bookings, and a React + TypeScript frontend.

## Run everything

Requires Docker.

```bash
docker compose up -d --build
```

| What                     | URL                        |
| ------------------------ | -------------------------- |
| Web app                  | http://localhost:8080      |
| API                      | http://localhost:3000/api  |
| API docs (Swagger)       | http://localhost:3000/docs |
| Manual API test scenarios | [docs/api-guide.md](docs/api-guide.md) |

## Develop locally

Requires Node.js 24 and Docker.

```bash
npm install
docker compose up -d postgres
npm run db:migrate && npm run db:seed

npm run dev:backend      # http://localhost:3000
npm run dev:frontend     # http://localhost:5173 (proxies /api to the backend)
```

| Command                | What it does                                               |
| ---------------------- | ---------------------------------------------------------- |
| `npm test`             | Backend tests (real Postgres, `tickets_test` database) and frontend tests |
| `npm run lint`         | ESLint for both packages                                   |
| `npm run format`       | Prettier                                                   |
| `npm run typecheck`    | TypeScript for both packages                               |
| `npm run api:types -w frontend` | Regenerate frontend API types from the running backend's OpenAPI spec |

## CI/CD

[.github/workflows/ci.yml](.github/workflows/ci.yml) runs on every pull request and on `main`:
lint, format check, typecheck, backend tests against a real Postgres, frontend tests and build, then Docker images.
On `main` the images are pushed to GitHub Container Registry (`ghcr.io/<owner>/concert-ticket-booking-backend|frontend`).

## Demo data

The seed creates 9 fictional concerts in real cities, with some tickets already sold so the
low-stock and sold-out states show up. Demo users are picked from the header (no auth, as the
assignment asks). Event photos are from [Unsplash](https://unsplash.com/license) and are free to use.
