# ADR-0043: Private follow-up log and Outreach

**Status:** Accepted. Builds on ADR-0041 and ADR-0042.
**Date:** 2026-12-31

## Context
Care notes are one overwritable box that parents can read and edit. Volunteers need a dated record of contacts that parents don't see.

## Decision
- `follow_ups` holds a child's profile id, the author, a date, a type (call, text, visit, in person) and an optional note. It is never written to Subsplash, shown on the household page, emailed or exported. Care notes are unchanged.
- Read and add: admins, Team Leads with children access, and volunteers with children access whose class the child is in. Checked on the server.
- Authors edit and delete their own entries; admins delete any.
- The log follows the child, so after a grade change the new class sees it and the old one doesn't.
- "Contacted" means an entry dated in the last 30 days. `/outreach` shows the viewer's class by that.
- Those without a class (Team Leads, admins) reach the log on the child's profile page.

## Consequences
- Migration `0019_follow_ups` must be applied before deploying. Until then the log is hidden and Outreach says it isn't available.
- A volunteer or Team Lead who is also a parent can read the log for their own child, through that role.
