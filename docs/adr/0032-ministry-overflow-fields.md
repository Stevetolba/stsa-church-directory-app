# 0032 — Team overflows across several Subsplash "Ministry" fields

## Status

Accepted

## Context

The volunteer roster's "Team" is the Subsplash multi-select custom field `Ministry`. Subsplash limits how many choices one field can hold, and that field is full, while the church keeps adding teams.

## Decision

Team is read from an ordered list of fields, `SUBSPLASH_MINISTRY_FIELD_NAME` (comma-separated, default `Ministry,Ministry 2`).

- A person's teams are the de-duplicated union of their choices in all listed fields; filter options are the union of every field's choices.
- On write, a team stays in the field the profile already holds it in, otherwise it goes to the first listed field that offers it. A listed field left with no teams is cleared.
- Listed fields that don't exist in Subsplash are ignored.

## Consequences

- Staff keep managing teams in Subsplash; the app shows one Team list.
- A third field needs an environment change only.
- Team names should be unique across the fields. A duplicate shows once and is assigned to the first field that offers it.
- Subsplash's own filters see the fields separately.

Rejected: a two-level Ministry/Team split (re-tags every volunteer and the Team field fills up too) and storing teams in the app database (drifts from Subsplash).
