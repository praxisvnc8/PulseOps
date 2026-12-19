# PulseOps

A lightweight, self-hostable **API uptime and service health monitoring platform** built with the **MERN stack + TypeScript**. Register HTTP/HTTPS endpoints, run automated and manual health checks, track downtime incidents and recoveries, and visualize availability and latency trends in a dark-first observability dashboard.

---

## Problem Statement

Developers and small engineering teams often deploy APIs and web services without a centralized way to detect outages, spot latency degradation, or track downtime history—yet deploying full enterprise monitoring stacks (Prometheus, Alertmanager, Grafana, distributed workers) is excessive for small projects. PulseOps provides a clean, single-process monitoring platform that runs locally with one MongoDB instance.

---

## Features

- **Monitor Management (CRUD)** — Create, list, search, filter, sort, inspect, edit, delete (with confirmation), pause, and resume HTTP/HTTPS monitors.
- **Configurable Probes** — `GET`/`HEAD` methods, check intervals (presets `30s`, `60s`, `5m`, `15m`; bounded `15s–86400s`), request timeouts (presets `5s`, `10s`, `30s`; strictly `< interval`), and custom expected HTTP status ranges (default `200–299`).
- **Automated & Manual Health Checks** — Single `node-cron` periodic scheduler with atomic MongoDB lease locks (no overlapping checks per monitor), bounded cross-monitor concurrency, immediate scheduler nudge on create/resume, `configVersion` staleness protection, and graceful shutdown.
- **SSRF & DNS-Rebinding Protection** — Uses Node's `node:http` / `node:https` with a custom DNS-pinned `lookup` callback to block private, loopback, link-local, CGNAT, cloud metadata (`169.254.169.254`), and IPv4-mapped IPv6 addresses by default; disables automatic redirects; caps drained response bytes.
- **Monitoring History & Retention** — Stores individual check results separately (`CheckResult` collection) with status, HTTP code (nullable), latency, failure category, error message, and source (`AUTO`/`MANUAL`), paginated newest-first, with a configurable TTL index (default 7 days).
- **Automatic Incident Lifecycle** — Opens an incident on transition to `DOWN`, guarantees at most one `OPEN` incident per monitor via a MongoDB partial unique index, preserves open incidents when paused, and resolves with `durationMs` on recovery.
- **Live Analytics Dashboard** — KPI cards, aggregate uptime percentage (`(successful ÷ total) × 100`, gracefully displaying `N/A` when empty), latency trend charts (failed checks excluded from latency averages and never plotted as `0 ms`), availability strip, recent incidents, and recent check activity across `1h`, `24h`, and `7d` windows.
- **Target-Change Reset Guard** — Changing a monitor's URL or HTTP method prompts explicit user confirmation before resetting its history and incident state.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| Frontend | React 19, TypeScript 6, Vite 8, Tailwind CSS v4, Lucide React, Recharts, React Router, TanStack Query |
| Backend | Node.js 22+, Express 4, TypeScript 5, Mongoose 8, `node-cron`, Zod, Pino, Helmet, CORS |
| Probe Client | Node.js `node:http` / `node:https` with pinned DNS lookup (chosen over `fetch()` to prevent DNS rebinding TOCTOU bypasses) |
| Database | MongoDB 7.0 (via Podman/Docker Compose, localhost-only port binding + persistent named volume) |
| Testing | Vitest, Supertest, isolated `pulseops_test` DB, controlled local HTTP fixture server |

---

## Architecture

PulseOps is a **modular monolith** following strict `Routes → Controllers → Services → Models` layering inside one backend process and one React SPA:

```mermaid
flowchart LR
  UI["React + TypeScript SPA<br/>(Vite :5173)"] -->|REST JSON /api/v1| API["Express API Server<br/>(Node.js :4000)"]
  API --> MW["Validation (Zod),<br/>Logging (Pino) & Error Middleware"]
  MW --> CTRL["Controllers"]
  CTRL --> SVC["Services<br/>(Monitor, Monitoring, Incident, Analytics)"]
  SCHED["Single node-cron Scheduler<br/>(Lease Locks + Concurrency Limit)"] --> SVC
  SVC --> PROBE["Secure HTTP/HTTPS Probe<br/>(Pinned DNS, No Redirects)"]
  PROBE -.-> TARGET["External HTTP/HTTPS Endpoints"]
  SVC --> DB[("MongoDB 7.0<br/>monitors · checkresults · incidents")]
```

### Repository Structure

```text
.
├── backend/
│   ├── src/
│   │   ├── config/        # Zod env validation, Pino logger, Mongoose connection
│   │   ├── controllers/   # HTTP request/response mapping
│   │   ├── jobs/          # Single node-cron monitoring scheduler
│   │   ├── middleware/    # Request logging, Zod validation, 404, error handler
│   │   ├── models/        # Monitor, CheckResult, Incident schemas & indexes
│   │   ├── routes/        # /api/v1 route definitions
│   │   ├── services/      # Probe, monitor CRUD, engine, incidents, analytics
│   │   ├── utils/         # AppError, API envelope, IP/SSRF guards, time ranges
│   │   ├── app.ts
│   │   └── server.ts      # Startup + graceful SIGINT/SIGTERM shutdown
│   ├── tests/
│   │   ├── helpers/       # Local HTTP fixture server
│   │   ├── unit/          # IP security, Zod validators, HTTP probe tests
│   │   └── integration/   # API, engine, locking, incidents, analytics tests
│   ├── .env.example
│   ├── package.json
│   └── tsconfig.json
├── frontend/
│   ├── src/
│   │   ├── components/    # StatusBadge, ConfirmDialog, Charts, Toasts, Pagination
│   │   ├── hooks/         # TanStack Query hooks & mutations
│   │   ├── layouts/       # Responsive dark-first sidebar layout
│   │   ├── pages/         # Dashboard, Monitors, Monitor Details, Incidents, Form
│   │   ├── services/      # Typed API client & PulseOps API functions
│   │   ├── types/         # Strict TypeScript interfaces
│   │   └── utils/         # Formatting & Tailwind merge helpers
│   ├── .env.example
│   ├── package.json
│   └── vite.config.ts     # Dev proxy (/api -> http://127.0.0.1:4000)
├── docs/
│   ├── requirements.md
│   ├── technical-design.md
│   ├── implementation-plan.md
│   ├── api-reference.md
│   ├── testing.md
│   └── code0-usage.md
├── compose.yaml           # Localhost-only MongoDB 7.0 with persistent volume
└── README.md
```

---

## Prerequisites

- **Node.js** 20+ (tested with `v22.23.4`) and **npm** 10+
- **Podman** + **Podman Compose** (or Docker + Docker Compose)
- **Git**

---

## Setup & Running Locally

### 1. Start MongoDB (Persistent Localhost-Only Container)
```bash
podman compose up -d
# (or: docker compose up -d)
```
Verify MongoDB is healthy:
```bash
podman exec pulseops-mongodb mongosh --quiet --eval "db.adminCommand('ping')"
```

### 2. Configure & Run the Backend
```bash
cd backend
cp .env.example .env
npm install
npm run build
npm run dev       # development watch mode (or: npm start for compiled dist/)
```
The API listens on `http://127.0.0.1:4000`. Verify:
```bash
curl http://127.0.0.1:4000/api/v1/health
```

### 3. Configure & Run the Frontend
In a second terminal:
```bash
cd frontend
cp .env.example .env   # optional; defaults to /api/v1 via Vite dev proxy
npm install
npm run dev
```
Open `http://127.0.0.1:5173/` in your browser.

---

## Environment Variables

### Backend (`backend/.env.example`)
| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | Runtime mode (`development`, `test`, `production`) |
| `HOST` | `127.0.0.1` | Server bind address (keep localhost in dev) |
| `PORT` | `4000` | API server port |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/pulseops` | MongoDB connection string |
| `CORS_ORIGIN` | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated allowed origins |
| `LOG_LEVEL` | `info` | Pino log level |
| `LOG_PRETTY` | `true` | Pretty console logs in development |
| `SCHEDULER_ENABLED` | `true` | Enables in-process `node-cron` checks |
| `SCHEDULER_TICK_SECONDS` | `5` | Scheduler poll interval |
| `MAX_CONCURRENT_CHECKS` | `5` | Max simultaneous outbound probes |
| `MAX_RESPONSE_BYTES` | `65536` | Drained HTTP response body byte cap |
| `CHECK_RETENTION_DAYS` | `7` | MongoDB TTL index retention for `checkresults` |
| `ALLOW_PRIVATE_TARGETS` | `false` | **MUST remain `false` outside automated tests** |

### Frontend (`frontend/.env.example`)
| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `/api/v1` | API base path (proxied in dev via `vite.config.ts`) |

---

## API Overview

All endpoints live under `/api/v1`. Full request/response contracts and error codes are documented in [docs/api-reference.md](docs/api-reference.md).

```text
GET    /api/v1/health

GET    /api/v1/monitors
POST   /api/v1/monitors
GET    /api/v1/monitors/:id
PATCH  /api/v1/monitors/:id
DELETE /api/v1/monitors/:id

POST   /api/v1/monitors/:id/check
POST   /api/v1/monitors/:id/pause
POST   /api/v1/monitors/:id/resume

GET    /api/v1/monitors/:id/checks
GET    /api/v1/monitors/:id/incidents

GET    /api/v1/dashboard/stats
GET    /api/v1/incidents
```

---

## Testing & Verification

### Backend Tests, Typecheck & Build
```bash
cd backend
npm run typecheck
npm test
npm run build
```
Verified output (`2026-12-19`):
- **4 test files passed, 30 tests passed** (0 unhandled errors) against an isolated `pulseops_test` MongoDB database and controlled local HTTP fixture server.
- Covers SSRF/IPv4/IPv6 blocking, Zod validation, HTTP status/redirect/timeout/connection error handling, CRUD, pause/resume, concurrent lease conflict (`409`), stale in-flight result discard, incident deduplication/recovery, target-change reset confirmation, cascade deletes, and uptime/latency math.
- See [docs/testing.md](docs/testing.md) for the full report and bug caught during testing (`trackCheck()` unhandled rejection fix in `monitoringService.ts`).

### Frontend Lint & Build
```bash
cd frontend
npm run lint
npm run build
```
Verified output: **0 ESLint errors/warnings** and clean `tsc -b && vite build`.

---

## Screenshots & Demonstration

All screenshots below were captured from the live running application (MongoDB 7.0 + Express API + React/Vite UI) against real HTTP/HTTPS endpoints (`https://example.com`, `https://api.github.com/zen`, `https://httpbin.org/status/503`, and a paused monitor for `https://www.iana.org/domains/reserved`).

### Dashboard Overview
![PulseOps Dashboard](docs/screenshots/dashboard.png)

### Monitors Directory
![PulseOps Monitors](docs/screenshots/monitors.png)

### Monitor Details & Latency History
![PulseOps Monitor Details](docs/screenshots/monitor-detail.png)

### Incidents Tracking
![PulseOps Incidents](docs/screenshots/incidents.png)

### Create / Edit Monitor Form
![PulseOps Monitor Form](docs/screenshots/monitor-form.png)

### Live Demo Walkthrough
1. **Empty Dashboard** — Confirm sidebar shows `API Connected` / `Database: connected`, uptime reads `N/A`, and empty states render cleanly.
2. **Validation & SSRF Guard** — Open **Add Monitor**, submit empty to verify inline field validation, then try `http://127.0.0.1:4000/api/v1/health` to show the backend rejecting loopback targets.
3. **Create Healthy Monitor** — Add `https://example.com` (`GET`, `60s`, `10s`); observe the scheduler immediately running an `AUTO` check and transitioning it to `UP`.
4. **Create Failing Monitor & Incident** — Add a failing endpoint (e.g., `https://httpbin.org/status/503`); verify it transitions to `DOWN`, opens a single `OPEN` incident, and remains open if paused.
5. **Monitor Details & Analytics** — Open a monitor's detail page to show `1h`/`24h`/`7d` switching, the availability strip, latency chart, and paginated check history.
6. **Target Change Reset** — Edit a monitor's URL to trigger the explicit history-reset confirmation dialog.

---

## AI Development Experience

Primary implementation, architecture scaffolding, backend/frontend development, automated tests, and documentation were built using **Google Antigravity** with human review and local verification. Key real bugs caught during verification included:
1. Missing `IMonitor` import typing in `monitorService.ts`.
2. React 19 `react-hooks/set-state-in-effect` violation in `MonitorFormPage.tsx` (refactored to a keyed editor component).
3. Unhandled promise rejection in `trackCheck()` (`monitoringService.ts`) surfaced by Vitest when manual check requests returned `409` errors.

---

## Frigga CodeZero Activities (3–5 Required)

> **Status:** All 4 genuine Frigga CodeZero activities are `COMPLETED` (`2026-12-19`). Full prompts, findings, independent reviews, and verification results are recorded in [docs/code0-usage.md](docs/code0-usage.md).

1. **Activity 1 — Backend Architecture, Validation & API Review** (`COMPLETED` — strict Zod schemas, explicit `confirmReset: true`, sequential delete with compensating rollback, consistent `ZodError` detail envelopes, `totalPages: 0` on empty results)
2. **Activity 2 — Monitoring Engine Concurrency, Timeout & SSRF Analysis** (`COMPLETED` — end-to-end DNS + HTTP timeout deadline, 60s lease margin, `configVersion` bump on interval/timeout edits, shutdown owned-lock cleanup)
3. **Activity 3 — Automated Test Suite Expansion & Review** (`COMPLETED` — added validation boundaries, reverse PATCH constraint checks, concurrent incident race test, post-resume failure test, `ENOTFOUND`/`EAI_AGAIN` DNS tests, and analytics window edge tests)
4. **Activity 4 — Final Codebase Maintainability & Integration Audit** (`COMPLETED` — handled `/health` `503` degraded payload in sidebar status badge, added loading/error states to Dashboard Monitor Health panel, removed unused `useMonitorIncidentsQuery` / `getMonitorIncidents`)

---

## Known Limitations

- **No authentication / single-user MVP:** Intended strictly for trusted local or private environments; do **not** expose unauthenticated to the public internet.
- **Observed uptime approximation:** Uptime reflects `(successful checks / total completed checks) × 100`, not continuous packet-level availability.
- **Redirects disabled:** `3xx` responses are treated as failures unless the user explicitly widens the expected status range.
- **In-process scheduler & no distributed workers:** Monitoring pauses when the backend process is down; multi-region/high-availability scheduling requires separate workers.
- **No alerting channels:** Incidents are displayed in the UI only (no email, Slack, Discord, or SMS notifications).
- **Load capacity unbenchmarked:** The 20-monitor capacity is an MVP design target and has not yet been load-tested.
- **No automated frontend component tests** yet (optional per assessment scope).
- **Bundle size notice:** Vite reports the single JS bundle is ~818 kB minified (~236 kB gzipped), largely from Recharts; route-level code splitting can reduce initial load.
- **No HTTPS/TLS certificate expiry monitoring, custom headers, or request bodies.**
- **Existing `backend` npm audit:** Minor transitive dev/dep advisories reported by `npm audit` on initial install; review before any production use.

---

## Potential Future Improvements

- User authentication, multi-user workspaces, and RBAC.
- Alert notifications (email, Discord, Slack, webhooks) with cooldown and consecutive-failure thresholds.
- Public read-only status pages and shareable uptime badges.
- Safe hop-by-hop redirect validation (re-validating every resolved IP per redirect hop).
- Route-based code splitting and React Testing Library component tests.
- Dedicated background worker queue (e.g., BullMQ/Redis) for horizontal scaling and multi-region checks.
- SSL/TLS expiry alerts, custom request headers, and keyword/JSON body assertions.
