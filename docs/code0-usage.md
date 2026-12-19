# CodeZero (`frigga.code0`) Usage Log

This file records genuine engineering activities performed with the **Frigga CodeZero** VS Code extension.

> **Transparency Note:** The primary autonomous agent in this session does not have direct tool access to invoke the `frigga.code0` VS Code extension GUI/commands. No CodeZero interactions have been fabricated or automated through undocumented APIs. Activities remain marked **PENDING** until the developer executes them inside VS Code and pastes back the actual outcome for verification and documentation.

---

## Activity 1 — Backend Architecture, Validation & API Review

- **Status:** `COMPLETED` (`2026-12-19`)
- **CodeZero Prompt Used:**
  > Review the PulseOps backend under `backend/src/` (specifically `routes/`, `controllers/`, `services/`, `validators/`, and `middleware/`). Check for gaps in Zod validation, inconsistent HTTP status codes or error envelopes, ObjectId handling, URL/method change reset semantics, and Express middleware ordering. List concrete issues ranked by severity with file paths and line numbers.
- **Assistance Provided (Genuine CodeZero Findings):**
  1. **High** (`monitorService.ts:227-232`): Target-change confirmation only rejected `confirmReset === false`, allowing omitted `confirmReset` to reset check history and incidents without explicit confirmation.
  2. **High** (`monitorService.ts:273-298`): Monitor update committed before deleting associated `CheckResult` and `Incident` documents, risking partial state on delete failure.
  3. **Medium** (`monitorValidators.ts`, `commonValidators.ts`): Plain `z.object(...)` schemas silently stripped unknown keys/typos instead of rejecting them.
  4. **Medium** (`errorHandler.ts:26-38` vs `validate.ts:16-61`): Fallback `ZodError` details omitted `location`, creating an inconsistent validation detail envelope.
  5. **Medium** (`monitorService.ts:392-398`, `incidentService.ts:137-145`): Pagination returned `totalPages: 1` when `total === 0` instead of `0`.
  - Also confirmed no defects in ObjectId validation, middleware ordering, URL/method `configVersion` reset handling, and 404/operational error envelopes.
- **Independent Review & Developer Decisions:**
  - Verified all 5 findings directly against the source code and accepted all 5.
  - **Nuance on Finding 2:** Rather than introducing a MongoDB multi-document transaction (which fails on standalone local `mongod` in `compose.yaml` without a replica set), implemented sequential deletion (`CheckResult` then `Incident`) with a snapshot compensating rollback of the monitor document on failure. The rollback test also caught that using `Promise.all(...)` would still execute `deleteIncidentsForMonitor` when `CheckResultModel.deleteMany` threw; switching to sequential deletes fixed that. True cross-collection ACID atomicity remains a replica-set deployment enhancement.
  - Confirmed the React frontend (`MonitorFormPage.tsx` and `pulseOpsApi.ts`) already sends `confirmReset: true` on target changes and sends no extra keys that `.strict()` would reject.
- **Verification:** Ran `backend` `npm run typecheck`, `npm test` (added assertions for omitted `confirmReset`, unknown fields, `totalPages: 0`, and simulated delete-failure rollback), `npm run build`, and `frontend` `npm run lint && npm run build`.
- **Outcome / Affected Files:**
  - `backend/src/services/monitorService.ts`
  - `backend/src/services/incidentService.ts`
  - `backend/src/validators/commonValidators.ts`
  - `backend/src/validators/monitorValidators.ts`
  - `backend/src/middleware/errorHandler.ts`
  - `backend/tests/unit/monitorValidators.test.ts`
  - `backend/tests/integration/apiAndEngine.test.ts`
  - `docs/api-reference.md`

---

## Activity 2 — Monitoring Engine Concurrency, Timeout & SSRF Analysis

- **Status:** `COMPLETED` (`2026-12-19`)
- **CodeZero Prompt Used:**
  > Analyze `backend/src/jobs/monitoringScheduler.ts`, `backend/src/services/monitoringService.ts`, and `backend/src/services/httpProbeService.ts` for race conditions, overlapping check execution, lease-lock leaks on crash or shutdown, `configVersion` staleness bugs, DNS rebinding / SSRF bypasses (including IPv4-mapped IPv6), redirect handling, and request timeout cleanup. Propose minimal, targeted fixes.
- **Assistance Provided (Genuine CodeZero Findings):**
  1. **Medium** (`httpProbeService.ts:108-110, 265-274`; `monitoringService.ts:88-98`): DNS lookup ran before starting the HTTP request timeout, allowing stalled DNS resolution to exceed `timeoutMs` and outlive the 45-second lease.
  2. **Low** (`monitorService.ts:243-254`; `monitoringService.ts:140-156`): Edits to `intervalSeconds` and `timeoutMs` did not increment `configVersion`, allowing an in-flight probe to overwrite `nextCheckAt` using the old interval.
  3. **Low** (`monitoringService.ts:37-50, 88-90`; `monitoringScheduler.ts:101`; `server.ts:35-45`): Shutdown waited at most 5 seconds, risking leaving a held lease behind until expiry on process exit.
  - Confirmed no defects in atomic lease acquisition, URL/method and expected-status staleness guards, DNS validation/pinning (including IPv4-mapped IPv6), redirect disabling, or HTTP response-size cleanup.
- **Independent Review & Developer Decisions:**
  - Verified and accepted all 3 findings.
  - **Finding 1:** Added an end-to-end deadline across DNS resolution (`resolveWithTimeout`) and the HTTP request using remaining budget (`remainingTimeoutMs`), and raised `leaseDurationMs` to `60_000` (2× max `timeoutMs`). Noted honestly that Node's `dns.lookup` wraps libc `getaddrinfo` and cannot forcefully cancel the OS threadpool call, so the timer bounds probe completion deterministically.
  - **Finding 2:** Added `intervalSeconds !== undefined || timeoutMs !== undefined` to `shouldBumpVersion` in `monitorService.ts`.
  - **Finding 3:** Instead of blocking `SIGINT`/`SIGTERM` shutdown for 30–60s, tracked `ownedLocks` (`monitorId -> lockUntil`) in `monitoringService.ts` and invoked `releaseAllOwnedLocks()` in `monitoringScheduler.stop()` right after the 5-second drain window. Any late-resolving probe sees its `lockUntil` token cleared and safely discards its result.
- **Verification:** Added tests for slow DNS timeout enforcement, `intervalSeconds` staleness guard, and shutdown lock release. Ran `backend` `npm run typecheck`, `npm test`, and `npm run build`.
- **Outcome / Affected Files:**
  - `backend/src/services/httpProbeService.ts`
  - `backend/src/services/monitoringService.ts`
  - `backend/src/services/monitorService.ts`
  - `backend/src/jobs/monitoringScheduler.ts`
  - `backend/tests/unit/httpProbeService.test.ts`
  - `backend/tests/integration/apiAndEngine.test.ts`

---

## Activity 3 — Automated Test Suite Expansion & Review

- **Status:** `PENDING`
- **Target Milestone:** After Phase 5 (Initial Vitest suite passing)
- **Suggested CodeZero Prompt (run in VS Code):**
  > Review `backend/tests/` and identify untested edge cases in monitor validation, incident duplicate prevention, pause/resume behavior while an incident is open, timeout/DNS failure categorization, and analytics uptime/latency calculations (including empty data windows). Suggest or draft concise Vitest test cases using the existing local fixture helpers without relying on external public APIs.
- **Assistance Provided:** _Pending developer execution in CodeZero._
- **Independent Review & Verification:** _Pending._
- **Outcome / Affected Files / Commit:** _Pending._

---

## Activity 4 — Final Codebase Maintainability & Integration Audit

- **Status:** `PENDING`
- **Target Milestone:** Phase 6 (Pre-submission)
- **Suggested CodeZero Prompt (run in VS Code):**
  > Perform a final pre-submission review of the PulseOps full-stack repository (`backend/src/` and `frontend/src/`). Focus on API contract mismatches between frontend types and backend responses, unused code, error/loading/empty state gaps, security hygiene (`.env` / secrets / CORS), and whether every interactive control triggers its real backend action. Summarize concrete findings and priorities.
- **Assistance Provided:** _Pending developer execution in CodeZero._
- **Independent Review & Verification:** _Pending._
- **Outcome / Affected Files / Commit:** _Pending._
