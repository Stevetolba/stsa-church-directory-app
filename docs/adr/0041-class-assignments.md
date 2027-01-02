# ADR-0041: Sunday School class assignments

**Status:** Accepted
**Date:** 2026-12-31

## Context
Volunteers follow up on the children in their own class. That needs a record of who has which class, which Subsplash's Ministry teams don't hold.

## Decision
- `class_assignments` stores a volunteer's profile id, a campus, and a grade range or (Tim's Tots) an age range. Children are matched when read, so they move classes as their grade or age changes. Only Members and Regular Attendees are included (2027-01-01; before, everyone but Former Attenders).
- Only volunteers and Team Leads on a Sunday School team (Tim's Tots, KATW, The Wave Middle School, The Wave High School) can be given a class. A class kept after leaving those teams isn't removed automatically; an admin can remove it.
- Admins assign any class to them. A Team Lead assigns or removes classes for volunteers who share one of their ministries, at the lead's own campus, within the grades or ages those shared ministries cover (`lib/classRules.ts`). The ministry must still have "Children and families" access (ADR-0036).
- Changes are logged as `access_changed`, because a class will open its children's follow-up logs.
- Assigning a class doesn't grant sign-in or ministry access, and doesn't narrow which children a volunteer can already open.

## Consequences
- Migration `0018_class_assignments` must be applied before deploying. Until then the Volunteers page works, without the Class column.
- The ministry-to-grades table is in code and matched by ministry name. Renaming a ministry in Subsplash stops its Team Leads assigning until the table is updated.
- Children in Kindergarten or above are never in an age (Tim's Tots) class, so a 5-year-old Kindergartner is only in their grade's class.
- The Sunday School report filters and weekly email still pick Tim's Tots by age alone.
