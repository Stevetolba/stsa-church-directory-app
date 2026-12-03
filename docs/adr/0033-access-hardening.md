# 0033 — Access hardening before opening the directory to more ministries

## Status

Accepted. Amends ADR-0010, ADR-0016 and ADR-0017.

## Context

More ministries need the directory. Before widening access: any volunteer could export parent contacts, bulk email left no record of what was sent, role changes waited up to 24 hours, and some APIs admitted training-only learners.

## Decision

- Exporting parent contacts needs the same permission as emailing parents (admin or Team Lead), enforced on `GET /api/children?includeParents=true`.
- Every bulk send is logged as `email_sent` or `email_failed` with the kind, recipient count and subject. Recipient addresses are not stored.
- Personal-email sessions re-check Subsplash every 15 minutes (cached per server instance). Removed access ends the session through `/api/session-ended`. A failed lookup keeps the previous answer. Learner sessions are not re-checked.
- Learners are refused by the children, care-notes, attendance and report APIs.

## Consequences

- Migration `0015_email_events` must be applied, or email events are silently not recorded.
- Middleware still reads the role from the cookie. A downgrade takes effect on pages and APIs within 15 minutes; an upgrade to admin needs a fresh sign-in before middleware stops redirecting away from People, Households and Birthdays.
- Volunteers can still see parent details on screen; only bulk export and email are restricted.
