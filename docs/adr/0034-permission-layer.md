# 0034 — One permission table, scoped by ministry

## Status

Accepted. First step toward opening the directory to every ministry; builds on ADR-0017 and ADR-0033.

## Context

Each feature had its own hand-written role check. Adding ministries that way means another flag and helper each time.

## Decision

- `lib/permissions.ts` holds one table of capabilities per tier (admin, Team Lead, volunteer, learner). The guards in `lib/rbac.ts` and the permission checks in routes ask `can()`.
- The session carries `ministries`, the person's Subsplash Ministry teams, re-checked with the rest of their access every 15 minutes.
- `can(user, capability, ministry)` and `scopeFor()` express the ministry limit, but nothing enforces it yet. Behaviour is unchanged.
- `canEmailChildren` stays as the Team Lead marker until ministry settings exist; deriving it from ministries now would remove email from Team Leads outside the Children's teams.

## Consequences

- Admin-only routes still use `requireAdmin`, and the sidebar, middleware and detail pages keep their role checks until audiences are enforced.
