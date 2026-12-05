# ADR-0039: One page to manage who has access

## Status
Accepted

## Context
Access was spread across three places: the `ADMIN_EMAILS` setting, the church
Workspace domain, and two Subsplash fields (`DirectoryAccess`,
`DirectoryRole`) set one person at a time from the edit form. There was no
way to see everyone who can sign in, or at what level.

## Decision
- A new admin page, Settings → User Access (`/settings/access`), lists
  everyone with access: name, email, level, ministries and last sign-in.
  Filter by level and search by name, email or ministry.
- Levels are the existing tiers (`lib/permissions.ts`): Admin, Team Lead,
  Volunteer and Training only. No new role or field.
- Admins can give, change or remove access for anyone in Subsplash. The
  page writes the same two fields the edit form does:

  | Level | DirectoryAccess | DirectoryRole |
  |---|---|---|
  | Admin | Yes | Admin |
  | Team Lead | Yes | Team Lead |
  | Volunteer | Yes | Volunteer |
  | Training only | No | Learner |
  | No access | No | Volunteer |

- Sign-in resolves a person by email and picks the profile that grants the
  most (ADR-0027). So a row is one email, and a change also clears access on
  any other profile sharing that email; otherwise removing access could
  leave it in place through a sibling profile.
- `ADMIN_EMAILS` and Workspace admins are shown but can't be changed here.
  Workspace accounts are listed only once they have signed in: there is no
  Google directory lookup.
- An admin can't change their own access, to avoid locking themselves out.
- Each change is logged as a new `access_changed` event
  (`"<email> · <old> → <new>"`), shown in the Activity Log. Migration 0017
  widens the `access_events` event-type check.
- Last sign-in reads the newest `sign_in` event per email, with no 30-day
  limit.

## Consequences
- Changes take effect at the person's next sign-in, or within 15 minutes
  for a signed-in session (ADR-0033).
- The list is built from the cached roster, so a change made in Subsplash
  directly shows up once the cache refreshes; changes made here refresh it.
- Migration 0017 must run before deploy, or recording an access change
  fails the check constraint. Recording is best-effort, so the change itself
  still saves.
