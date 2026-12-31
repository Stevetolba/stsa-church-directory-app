# ADR-0040: Volunteers get the weekly report; Sundays can be canceled

**Status:** Accepted. Extends ADR-0028.
**Date:** 2026-12-30

## Decision
- The weekly Sunday School email also goes to volunteers of that campus who can see the report in the app: directory access, plus a "Children and families" ministry with "Volunteers can view" on (ADR-0036). Team Leads are unchanged (every campus Team Lead). If the ministry settings can't be read, only Team Leads are emailed.
- An admin can mark a date with no check-ins as canceled from the report's By date view, and undo it. Stored in `app_settings` (no migration).
- The email leads with children's birthdays and lists only the class bands (no "All Sunday School" section). A child matching no band is not listed, though the subject total counts them.
- A canceled date is left out of the series report, absentee list, absentee email and the email's "this month" counts. No weekly email is sent for a canceled Sunday.

## Consequences
- Children's names and birthdays reach more people.
- A Sunday must be canceled before Wednesday noon only if it would otherwise be emailed; with no check-ins nothing is sent anyway.
