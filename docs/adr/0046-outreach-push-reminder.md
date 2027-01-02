# ADR-0046: Monday outreach push reminder

**Status:** Accepted. Builds on ADR-0041 and ADR-0043.
**Date:** 2027-01-01

## Context
Volunteers with a class should be reminded on Monday at noon to follow up with their children.

## Decision
- A web push notification, not email. It is off until the person turns it on, and they can turn it off from the same switch on My Class or Outreach. The setting is per device.
- Sent only to people who still have a class and may see children, and only when someone in the class hasn't been contacted in 30 days.
- The notification gives counts, never names, because it shows on a locked screen.
- Vercel runs the cron on Mondays at 16:00 and 17:00 UTC; the run that lands in the noon hour Eastern sends. Vercel Hobby may start it any time within that hour.
- `push_subscriptions` stores the browser's push address. Only the browser vendors' push services are accepted.

## Consequences
- Migration `0021_push_subscriptions` and the VAPID keys are needed before the switch works.
- iPhone and iPad need the app on the Home Screen (iOS 16.4 or later).
