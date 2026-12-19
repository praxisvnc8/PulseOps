# PulseOps — Technical Design

## Architecture Style

PulseOps is a **modular monolith** with three runtime components:

```text
React + TypeScript SPA (Vite)
        │  REST JSON (/api/v1)
        ▼
Node.js + Express + TypeScript Server
  ├── Routes → Controllers → Services → Models
  ├── Centralized Error & Request-Logging Middleware (Pino)
  └── In-Process Monitoring Engine (node-cron + bounded concurrency pool)
        │  Mongoose 8
        ▼
MongoDB 7 (localhost-only Podman Compose volume)
```

## Key Architectural Decisions

### 1. Secure HTTP Client (`node:http` / `node:https` with Pinned DNS Lookup)
Although the Node.js runtime provides the Fetch API, standard `fetch()` performs internal DNS resolution separately from validation, leaving a TOCTOU window vulnerable to DNS rebinding. PulseOps therefore uses Node's built-in `node:http` and `node:https` modules inside `backend/src/services/httpProbeService.ts`:
- Parses URLs strictly (`http:` / `https:` only, rejects embedded credentials `user:pass@host`).
- Validates literal IPs and resolves hostnames inside a custom `lookup` callback passed directly to the HTTP socket so the validated IP is the exact IP connected to.
- Blocks loopback, private RFC 1918, link-local (including `169.254.169.254` cloud metadata), CGNAT (`100.64.0.0/10`), multicast, broadcast, unspecified, IPv6 ULA/link-local/loopback, and IPv4-mapped IPv6 addresses (`::ffff:127.0.0.1`, etc.) unless `ALLOW_PRIVATE_TARGETS=true` (used strictly in automated test environments for local fixtures).
- Disables automatic HTTP redirects (`3xx` is recorded directly as an outcome outside the expected range unless the user explicitly configures a status range including it).
- Enforces strict timeout (destroys socket cleanly via `AbortController` + timer) and caps drained response body bytes (default 64 KiB) to avoid memory exhaustion.

### 2. Scheduler, Locking & Race Protection
Instead of spawning one timer per monitor, a single `node-cron` ticker runs every `SCHEDULER_TICK_SECONDS` (default 5s):
- Queries due monitors where `enabled === true`, `nextCheckAt <= now`, and `lockUntil` is absent or expired.
- Claims each monitor atomically via `findOneAndUpdate` setting `lockUntil` (lease = `timeoutMs + 10_000`) and tracking `configVersion`.
- Runs checks through a bounded in-memory concurrency semaphore (`MAX_CONCURRENT_CHECKS`, default 5).
- Manual checks (`POST /api/v1/monitors/:id/check`) acquire the **same** atomic lease lock and reject concurrent requests with HTTP `409 Conflict` if a check is already running, or `409 Conflict` if paused.
- When persisting results, the update checks that `configVersion` still matches and the monitor has not been deleted or paused; stale in-flight results are discarded instead of corrupting newer state.
- On graceful shutdown (`SIGINT`/`SIGTERM`), the scheduler stops accepting ticks, waits briefly for active probes (up to a bounded timeout), releases locks, closes the HTTP server, and disconnects Mongoose.

### 3. MongoDB Data Model & Indexes

#### `monitors`
- `name`: string (required, trimmed, 1–100 chars)
- `url`: string (required, HTTP/HTTPS, no credentials, max 2048 chars)
- `description`: string (optional, default `""`, max 500 chars)
- `method`: `"GET" | "HEAD"` (default `"GET"`)
- `intervalSeconds`: integer (15–86400, default 60)
- `timeoutMs`: integer (1000–30000, default 10000; must be `< intervalSeconds * 1000`)
- `expectedStatusMin`: integer (100–599, default 200)
- `expectedStatusMax`: integer (100–599, default 299; `>= expectedStatusMin`)
- `enabled`: boolean (default `true`)
- `currentStatus`: `"PENDING" | "UP" | "DOWN" | "PAUSED" | "UNKNOWN"` (default `"PENDING"`)
- `lastCheckedAt`: Date | null
- `nextCheckAt`: Date | null
- `latestResponseTimeMs`: number | null
- `latestStatusCode`: number | null
- `configVersion`: integer (default 1; incremented on target reset / pause / resume)
- `lockUntil`: Date | null (internal scheduling lease)
- `createdAt`, `updatedAt`: timestamps

Indexes:
- `{ enabled: 1, nextCheckAt: 1, lockUntil: 1 }` — scheduler due-monitor query
- `{ currentStatus: 1, name: 1 }` — filtering/sorting

#### `checkresults`
- `monitorId`: ObjectId (ref `Monitor`, required)
- `status`: `"UP" | "DOWN"` (required)
- `statusCode`: number | null
- `responseTimeMs`: number (required, `>= 0`)
- `failureCategory`: `"HTTP_ERROR" | "TIMEOUT" | "DNS_ERROR" | "CONNECTION_ERROR" | "TLS_ERROR" | "SECURITY_BLOCKED" | "UNKNOWN_ERROR" | null`
- `errorMessage`: string | null
- `source`: `"AUTO" | "MANUAL"` (required)
- `checkedAt`: Date (required)

Indexes:
- `{ monitorId: 1, checkedAt: -1 }` — paginated history & per-monitor analytics
- `{ checkedAt: -1 }` — dashboard-wide analytics & recent activity
- `{ checkedAt: 1 }` with `expireAfterSeconds` (default `604800`, 7 days) — configurable retention TTL

#### `incidents`
- `monitorId`: ObjectId (ref `Monitor`, required)
- `status`: `"OPEN" | "RESOLVED"` (required)
- `startedAt`: Date (required)
- `resolvedAt`: Date | null
- `durationMs`: number | null
- `reason`: string (required)

Indexes:
- `{ monitorId: 1 }` with `unique: true` and `partialFilterExpression: { status: "OPEN" }` — enforces at most one open incident per monitor at the database layer
- `{ monitorId: 1, startedAt: -1 }` — per-monitor incident history
- `{ status: 1, startedAt: -1 }` — incident list filtering and recent incidents

### 4. Uptime & Latency Semantics
- Time windows: `1h`, `24h`, `7d` (default `24h`).
- `uptimePercent = totalChecks > 0 ? round((successfulChecks / totalChecks) * 100, 2) : null`.
- `avgResponseTimeMs`, `minResponseTimeMs`, `maxResponseTimeMs` are calculated over **successful (`UP`) checks only**; returns `null` when zero successful checks exist.
- Failed checks are never plotted as `0 ms` successes; latency charts plot successful response latency and explicitly surface failures as separate markers/bars or availability strips.
- Dashboard-wide uptime aggregates `sum(UP) / sum(total)` across all checks in the selected range, including historical checks belonging to currently paused monitors.

### 5. Consistent API Envelopes
Success:
```json
{ "success": true, "data": ... , "meta": { ... } }
```
Error:
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request payload",
    "details": [{ "field": "url", "message": "URL must use http or https" }]
  }
}
```
Stack traces and internal secrets are never returned in API responses.
