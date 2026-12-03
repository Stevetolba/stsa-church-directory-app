# 0035 — Per-ministry access settings

## Status

Accepted. Not enforced yet.

## Context

Access should be configured per ministry, not per person (ADR-0034). Admins need to choose each ministry's audience and what its Team Leads and volunteers may do.

## Decision

- Admins edit one row per ministry at `/settings/ministries`: audience (Children and families, Adult members, Own team only), Team Lead email and export, and volunteer view.
- The ministry list comes from the Subsplash Ministry fields.
- Only changed ministries are stored (`ministry_access`). Defaults live in `lib/ministryRules.ts`: Tims Tots, KATW, The Wave Middle School and The Wave High School get Children and families with lead email and export; everything else is Own team only with neither.
- Names are matched ignoring case, apostrophes and extra spaces.

## Consequences

- Migration `0016_ministry_access` must be applied before the page can load or save in production.
- Nothing reads these settings for access decisions yet. Before enforcing them, check that every current Team Lead who emails parents belongs to a ministry with lead email on.
- Renaming a ministry in Subsplash returns it to the default.
