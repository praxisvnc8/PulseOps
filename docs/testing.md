# PulseOps — Testing Report

## Automated Test Suite (Backend)

Tests use **Vitest** and **Supertest** against an isolated MongoDB database (`pulseops_test`, dropped after the suite finishes) and a controlled local HTTP fixture server (`backend/tests/helpers/fixtureServer.ts`) with **no dependency on external public APIs**.

### Run Commands
```bash
cd backend
npm run typecheck
npm test
npm run build
```

### Verified Results (`2026-12-19`)

```text
Test Files  4 passed (4)
     Tests  30 passed (30)
  Duration  3.08s
```

| Test File | Tests | What Is Covered |
| --- | ---: | --- |
| `tests/unit/ipSecurity.test.ts` | 5 | IPv4/IPv6 private, loopback, link-local, metadata (`169.254.169.254`), CGNAT, ULA, NAT64, IPv4-mapped IPv6 (`::ffff:127.0.0.1`, `::ffff:7f00:1`), blocked hostnames, protocol/credential rejection, public IP allowlist, explicit test opt-in. |
| `tests/unit/monitorValidators.test.ts` | 5 | Default creation values, empty name/bad scheme/credentials/unsupported method rejection, `timeoutMs >= intervalSeconds * 1000`, invalid status ranges, empty PATCH rejection, strict unknown-key rejection, inclusive min/max boundaries (name, URL, interval, timeout, status). |
| `tests/unit/httpProbeService.test.ts` | 10 | `200 GET`, `204 HEAD`, `404`/`500` classification as `HTTP_ERROR`, redirects disabled (target never hit), timeout handling (`TIMEOUT`), end-to-end slow DNS timeout deadline, `ENOTFOUND`/`EAI_AGAIN` DNS categorization (`DNS_ERROR`), connection refused (`CONNECTION_ERROR`), private target block (`SECURITY_BLOCKED`), response byte cap, custom expected HTTP status range. |
| `tests/integration/apiAndEngine.test.ts` | 10 | `/api/v1/health`, CRUD + validation + invalid ObjectId + malformed JSON + unknown route + search/filter + bidirectional cross-field PATCH merge + cascade delete, UP/DOWN/incident creation + sequential & concurrent duplicate prevention + pause keeping incident OPEN + post-resume failure + manual check rejected while paused + resume/recovery duration calculation + check history pagination, explicit `confirmReset: true` guard + sequential delete rollback, concurrent check lease rejection (`409 CHECK_IN_PROGRESS`), stale in-flight result discard on mid-flight pause and `intervalSeconds` edit, shutdown owned-lock release, empty (`null`/`N/A`), out-of-window, `DOWN`-only, and mixed analytics. |

### Bug Caught and Fixed by Testing
- Running `apiAndEngine.test.ts` surfaced 2 unhandled promise rejections originating from `trackCheck()` in `backend/src/services/monitoringService.ts`: `promise.finally(cleanup)` created a derived rejected promise without a rejection handler whenever a manual check threw `AppError` (e.g., `409 MONITOR_PAUSED` or `409 CHECK_IN_PROGRESS`).
- Replaced `promise.finally(cleanup)` with `promise.then(cleanup, cleanup)` in commit `c86cc40`. Re-running Vitest produced **0 unhandled errors** and **24/24 passing tests**.

---

## Frontend Verification

```bash
cd frontend
npm run lint
npm run build
```

- **ESLint 10 (including React Hooks rules):** 0 errors, 0 warnings.
  - Caught and fixed one `react-hooks/set-state-in-effect` issue in `MonitorFormPage.tsx` by splitting into a data-loading wrapper and a keyed `MonitorFormEditor` component.
- **TypeScript + Vite 8 production build (`tsc -b && vite build`):** Passed cleanly in ~493ms (`dist/` generated; chunk size warning noted for future code splitting).

---

## Live End-to-End API Smoke Test (Through Vite Dev Proxy)

With Podman MongoDB (`127.0.0.1:27017`), Express backend (`127.0.0.1:4000`, `ALLOW_PRIVATE_TARGETS=false`), and Vite dev server (`127.0.0.1:5173`) running:

1. `GET http://127.0.0.1:5173/api/v1/health` → `200 OK`, `database: "connected"`.
2. `POST http://127.0.0.1:5173/api/v1/monitors` with `http://127.0.0.1:4000/api/v1/health` → `400 VALIDATION_ERROR` (`Target IP address "127.0.0.1" is in a restricted range`).
3. `POST http://127.0.0.1:5173/api/v1/monitors` with `https://example.com` → `201 Created`, scheduler nudged immediately, automatic probe completed with `status: "UP"`, `statusCode: 200`, `responseTimeMs: 81`, `source: "AUTO"`.
4. `GET http://127.0.0.1:5173/api/v1/dashboard/stats?range=24h` → accurately reported `counts.up: 1`, `uptimePercentage: 100`, `avgResponseTimeMs: 81`, bucketed `latencyTrend`, and `recentActivity`.
5. `DELETE /api/v1/monitors/:id` → `200 OK`, test monitor cleaned up.

---

## Visual Screenshot Verification (`2026-12-19`)
- Captured 5 live PNG screenshots (`docs/screenshots/dashboard.png`, `monitors.png`, `monitor-detail.png`, `incidents.png`, `monitor-form.png`) via headless Google Chrome against the running stack populated with 4 real endpoints (`UP`, `DOWN`, `PAUSED`, and 1 `OPEN` incident).
- Visual inspection caught that Recharts' default `<Area>` draw-in animation caused `monitor-detail.png` to snapshot before the line finished drawing; set `isAnimationActive={false}` in `frontend/src/components/LatencyCharts.tsx` and re-captured crisp final PNGs.

## Not Yet Verified (Honest Status)
- **Automated frontend component tests (e.g., React Testing Library):** Not included in the MVP; optional per assessment requirements.
- **Sustained 20-monitor load test:** Not benchmarked yet; 20 monitors is an architectural target pending measured load testing.
