# ADR-0042: The My Class screen

**Status:** Accepted. Builds on ADR-0041.
**Date:** 2026-12-31

## Decision
- A volunteer (including a Team Lead) with a class lands on `/my-class`; without one, nothing changes. Admins with a class get the menu item only.
- An assignment grants no access by itself: the person still needs children access (ADR-0036).
- `/my-class/[id]` serves only children in the viewer's own classes. Other child pages are unchanged.
- Attendance is the last 4 Sundays the campus's class was held (canceled dates skipped). A date with no check-ins at all shows "no data", not absent.
- Phones get a bottom tab bar. It holds only screens that exist; Outreach and the month calendar come later.
- Page views are logged as `directory_read`.

## Update 2027-01-01
Admins get the same kind of phone tab bar, with People, Birthdays, Volunteers, Events, Reports and Updates (household updates). An admin with a class sees the admin tabs; My Class stays in the drawer. Staff keep the drawer only.
