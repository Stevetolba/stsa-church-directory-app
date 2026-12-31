# ADR-0044: Month calendar for class volunteers

**Status:** Accepted. Builds on ADR-0041 and ADR-0042.
**Date:** 2026-12-31

## Context
Volunteers with a class want one month view of Sunday School, children's events and their kids' birthdays. The app didn't record which Subsplash calendar an event was on.

## Decision
- Events now carry `calendar_ids` (`include=calendars`). A synthesized occurrence takes its series' calendars.
- `/calendar` shows, for those with a class: their campuses' Sunday School series (canceled weeks struck through), "Children & Youth Calendar" events, and birthdays of the children in their classes.
- Events have no campus field. A title naming only a campus the viewer doesn't teach ("LB", "ARL" or the full name) is left out; a title naming none shows to both.
- All ages' Children & Youth events show, not only the viewer's grades.
- The arrows go six months either side of today.

## Consequences
- A campus event whose title doesn't say so shows to both campuses.
- A multi-day event shows on its first day only.
- Renaming or replacing the Subsplash calendar with a new one needs `CHILDREN_YOUTH_CALENDAR_ID` updated.
