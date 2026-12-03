# 0037 — Adult-member directory and audience email

## Status

Accepted. Completes the audiences of ADR-0035 and extends ADR-0036.

## Context

Ministries outside Children and Youth need to reach adults or their own team, without seeing everything staff see.

## Decision

- An "Adult members" ministry opens `/directory`: adults whose status is Member or Regular Attendee, showing name, phone, email and campus only. Anyone who is a child by household role, age or school grade is left out. Team Leads always see it; volunteers need "Volunteers can view".
- A Team Lead with "Team Leads can email" can email that directory (a search or campus is required), or, for an "Own team only" ministry, their own team from the Volunteers page. Admins can email any team.
- "Team Leads can export" allows the directory CSV. Without it the API returns at most 50 people a page.
- Recipients are worked out on the server and sent in BCC with a copy to the sender. The compose dialog shows a count, not addresses.
- Reads and sends are recorded in the access log.

## Consequences

- A campus filter alone is enough to email every adult member at that campus, so turn email on only for ministries that should be able to.
- Without export, a viewer can still page through the directory; the limit stops one-click copying, not reading.
