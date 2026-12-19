# PulseOps — Requirements Summary

> Derived from the project brief and [PulseOps_requirements.docx](../PulseOps_requirements.docx) (preserved unmodified).

## Overview

PulseOps is a single-user, self-hosted API uptime and service health monitoring MVP built on the MERN stack with TypeScript. It periodically probes registered HTTP/HTTPS endpoints, records check history in MongoDB, detects downtime incidents and recoveries, and visualizes availability and latency trends in a dark-first React dashboard.

## Functional Requirements (MVP)

| ID | Requirement | Key Details |
| --- | --- | --- |
| FR-01 | Monitor Management | Create, list, inspect, edit, delete (with confirmation), pause, resume, and manually check HTTP/HTTPS monitors. Config includes name, URL, optional description, method (`GET`/`HEAD`), interval (presets 30s/60s/300s/900s; bounded 15s–86400s), timeout (presets 5s/10s/30s; bounded 1s–30s, strictly `< interval`), expected status range (default `200–299`), and enabled state. Editing URL or method resets history and open incidents after explicit user confirmation. |
| FR-02 | Monitoring Engine | Single `node-cron` periodic scheduler querying due monitors (`enabled: true`, `nextCheckAt <= now`). Uses Node HTTP/HTTPS client with DNS-pinned SSRF validation, zero redirect following, bounded response bytes, strict timeouts, per-monitor atomic lease locks + `configVersion` staleness guard, bounded cross-monitor concurrency, and graceful shutdown. Classifies status as `UP`, `DOWN`, `PENDING`, `PAUSED`, or `UNKNOWN`. |
| FR-03 | Monitoring History | Separate `CheckResult` collection storing timestamp, outcome (`UP`/`DOWN`), HTTP status code (nullable), `responseTimeMs`, `failureCategory`, `errorMessage`, and `source` (`AUTO`/`MANUAL`). Supports chronological pagination and configurable retention (default 7 days via MongoDB TTL index). |
| FR-04 | Incident Management | Automatically opens an `OPEN` incident when an active monitor transitions to `DOWN` (from `UP` or initial `PENDING`/`UNKNOWN`). Prevents duplicate open incidents per monitor via a partial unique index. Resolves on recovery (`UP`) and calculates `durationMs`. Pausing does not falsely resolve an open incident. |
| FR-05 | Dashboard & Analytics | Real database-backed KPIs (total, up, down, paused, pending/unknown, average successful response time, aggregate uptime percentage), latency trends, recent incidents, and recent check activity across `1h`, `24h`, and `7d` time windows. Displays `N/A` when there is insufficient data. |
| FR-06 | Error Handling & Validation | Zod request validation, consistent JSON response/error envelopes, centralized Express error middleware, invalid ObjectId handling, DB error mapping, SSRF/URL/timeout validation, and React loading/empty/error states. |

## Out of Scope (MVP)

User authentication, RBAC, multi-tenancy, email/SMS/Discord alerting, public status pages, distributed workers, Redis queues, Kubernetes, WebSockets, custom request headers/bodies, TCP/DNS/ICMP/SSL checks, billing, and complex CI/CD.
