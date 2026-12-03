# 0036 — Ministry settings limit access

## Status

Accepted. Replaces the "any volunteer sees children" rule of ADR-0011 and extends ADR-0035.

## Context

Ministries beyond Children and Youth need the directory, so being a volunteer can no longer imply access to families.

## Decision

`lib/ministryScope.ts` works out each non-admin's access from their Subsplash ministries and the saved settings, taking the union across ministries.

- Children and family views, care notes, check-in records and Sunday School reports need a "Children and families" ministry. Volunteers also need "Volunteers can view".
- Parent email and parent export need a Team Lead in such a ministry with that switch on.
- Team Leads read the roster of their own ministries and export it where export is on. Volunteers read a roster only for "Own team only" ministries.
- Someone with no ministry gets none of these. Admins are unaffected.
- Limits apply on deploy. If settings can't be read, the built-in defaults are used.

## Consequences

- Tag people with their ministry in Subsplash, or they lose access.
- `scripts/ministry-access-impact.ts` lists who is affected before deploying.
- The weekly Sunday School email still goes to every campus Team Lead, whatever their ministry.
- The "Adult members" audience and email for adult or own-team audiences are not built yet.
