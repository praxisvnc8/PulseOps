# PulseOps — REST API Reference

Base URL (local development): `http://127.0.0.1:4000/api/v1`

## Response Envelopes

### Success
```json
{
  "success": true,
  "data": { ... },
  "meta": { ... }
}
```
`meta` is included on paginated endpoints and on `PATCH /api/v1/monitors/:id` (`{ "historyReset": boolean }`).

### Error
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [
      { "location": "body", "field": "url", "message": "Only HTTP and HTTPS URLs are permitted" }
    ]
  }
}
```

### Common Error Codes
| HTTP | Code | Meaning |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Body, query, or path params failed Zod validation (including invalid ObjectId). |
| 400 | `INVALID_JSON` | Request body contained malformed JSON. |
| 404 | `MONITOR_NOT_FOUND` | Monitor ID does not exist. |
| 404 | `ROUTE_NOT_FOUND` | Unknown endpoint path or method. |
| 409 | `CHECK_IN_PROGRESS` | Manual check requested while another check holds the monitor lease. |
| 409 | `MONITOR_PAUSED` | Manual check requested while the monitor is paused. |
| 409 | `TARGET_CHANGE_CONFIRMATION_REQUIRED` | `url` or `method` changed without `confirmReset: true`. |
| 409 | `DUPLICATE_RESOURCE` | Conflicting unique record (e.g., concurrent open incident). |
| 500 | `INTERNAL_SERVER_ERROR` | Unexpected error (stack traces are never exposed). |
| 503 | Degraded health payload | Database is not connected on `/api/v1/health`. |

---

## Endpoints

### `GET /api/v1/health`
Checks server and MongoDB connectivity.
- **200 OK** when MongoDB is connected, **503 Service Unavailable** when degraded.
```json
{
  "success": true,
  "data": {
    "status": "ok",
    "uptimeSeconds": 42,
    "timestamp": "2026-12-19T11:30:00.000Z",
    "database": "connected"
  }
}
```

---

### `GET /api/v1/monitors`
Lists configured monitors with attached uptime metrics for the chosen window.
- **Query params:**
  - `search` (optional string) — case-insensitive substring match on `name` or `url` (regex-escaped).
  - `status` (optional) — `PENDING | UP | DOWN | PAUSED | UNKNOWN`.
  - `sortBy` (default `createdAt`) — `name | status | responseTime | lastCheckedAt | createdAt`.
  - `sortOrder` (default `desc`) — `asc | desc`.
  - `range` (default `24h`) — `1h | 24h | 7d`.

---

### `POST /api/v1/monitors`
Registers a new HTTP/HTTPS endpoint monitor. When `enabled` is `true`, the monitor starts as `PENDING` with `nextCheckAt = now` and nudges the scheduler immediately.
- **Request body:**
```json
{
  "name": "Example API",
  "url": "https://api.example.com/health",
  "description": "Primary API readiness endpoint",
  "method": "GET",
  "intervalSeconds": 60,
  "timeoutMs": 10000,
  "expectedStatusMin": 200,
  "expectedStatusMax": 299,
  "enabled": true
}
```
- **Constraints:**
  - `name`: 1–100 chars (required).
  - `url`: valid absolute `http://` or `https://` URL, max 2048 chars, no embedded credentials; private/loopback/link-local/metadata destinations rejected unless `ALLOW_PRIVATE_TARGETS=true` (test-only).
  - `description`: max 500 chars (optional, default `""`).
  - `method`: `GET` or `HEAD` (default `GET`).
  - `intervalSeconds`: integer `15..86400` (default `60`).
  - `timeoutMs`: integer `1000..30000`, strictly `< intervalSeconds * 1000` (default `10000`).
  - `expectedStatusMin` / `expectedStatusMax`: integers `100..599`, `max >= min` (defaults `200..299`).
- **201 Created** returns the created monitor DTO.

---

### `GET /api/v1/monitors/:id`
Returns monitor configuration, analytics summary, latency time series (last 60 checks in range, with `responseTimeMs: null` for failed checks), and latest 10 incidents.
- **Query params:** `range` (`1h | 24h | 7d`, default `24h`).

---

### `PATCH /api/v1/monitors/:id`
Updates one or more monitor fields. All body, query, and param schemas use strict validation (unknown keys return `400 VALIDATION_ERROR`). Validates cross-field constraints against the **merged** monitor configuration.
- Changing `url` or `method` requires explicit `confirmReset: true`; omitting it or passing `false` returns `409 TARGET_CHANGE_CONFIRMATION_REQUIRED`.
- Confirmed target changes reset `currentStatus` (`PENDING`/`PAUSED`), clear latest metrics, delete prior check history & incidents, and increment `configVersion`. On standalone MongoDB (no replica set), a compensating rollback restores the previous monitor snapshot if deletion fails.
- **200 OK** returns updated monitor DTO with `meta: { "historyReset": true | false }`.

---

### `DELETE /api/v1/monitors/:id`
Deletes the monitor and cascades deletion of its `CheckResult` and `Incident` records.
- **200 OK:** `{ "success": true, "data": { "id": "...", "deleted": true } }`.

---

### `POST /api/v1/monitors/:id/check`
Triggers an immediate manual health check using the exact same lease-locking and probe logic as automated checks.
- **200 OK** returns `{ skipped, monitorStatus, checkResult }`.
- **409 Conflict** with `MONITOR_PAUSED` or `CHECK_IN_PROGRESS` when unavailable.

---

### `POST /api/v1/monitors/:id/pause`
Sets `enabled: false`, `currentStatus: "PAUSED"`, clears `nextCheckAt` and `lockUntil`, and increments `configVersion`. Does **not** falsely resolve any open incident.

---

### `POST /api/v1/monitors/:id/resume`
Sets `enabled: true`, `currentStatus: "PENDING"`, `nextCheckAt: now`, increments `configVersion`, and nudges the scheduler.

---

### `GET /api/v1/monitors/:id/checks`
Returns paginated check results ordered newest first.
- **Query params:** `page` (default `1`), `limit` (default `20`, max `100`).

---

### `GET /api/v1/monitors/:id/incidents`
Returns paginated incidents for the specified monitor ordered newest first.
- **Query params:** `page` (default `1`), `limit` (default `20`, max `100`).

---

### `GET /api/v1/incidents`
Lists incidents across all monitors ordered newest first.
- **Query params:** `page` (default `1`), `limit` (default `20`, max `100`), `status` (`OPEN | RESOLVED`), `monitorId` (ObjectId).

---

### `GET /api/v1/dashboard/stats`
Aggregates real MongoDB records for the dashboard overview.
- **Query params:** `range` (`1h | 24h | 7d`, default `24h`).
- Returns:
  - `counts`: `{ total, up, down, paused, pending, unknown }`
  - `metrics`: `{ totalChecks, successfulChecks, failedChecks, uptimePercentage | null, avgResponseTimeMs | null }`
  - `uptimeFormula`: observed check success rate formula
  - `latencyTrend`: time-bucketed average latency (successful checks only), uptime %, total checks, and failed checks
  - `recentIncidents`: latest 6 incidents
  - `recentActivity`: latest 10 completed check results
