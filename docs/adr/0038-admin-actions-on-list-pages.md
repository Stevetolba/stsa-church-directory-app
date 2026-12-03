# ADR-0038: Admins can email, invite and export from every people list

## Status
Accepted

## Context
Only the People page offered admins all three actions. Households had export
only, Birthdays had none, and Children, Volunteers and the Member Directory
were missing one or two.

## Decision
- Households, Birthdays, Children and Youth, Volunteers and Member Directory
  now give admins Email, Invite to Training and Export CSV. Pages keep any
  email button they already had.
- The page sends the profile ids it is showing to `POST /api/admin/email`
  (`requireAdmin`), which looks up the addresses and returns only a count.
- Anyone under 18 is never emailed or invited directly: their guardians or
  parents are, once each. Under-18s with no parent listed are reported as
  not reached. Age comes from date of birth, else household role or grade.
- Pages that required a filter before email or export still do. Volunteers
  does not: the roster is already a bounded list.
- Invitations stay capped at 500 per request.
- Sends are logged as `admin-email`.

## Consequences
The People page is unchanged and still emails and invites the profiles
themselves, including any under-18s its filters match.
