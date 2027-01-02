# Deployment — Vercel + real Subsplash

Production runs on **Vercel** against the **real Subsplash API**. This is the
runbook for a first production cut and for routine redeploys.

## 1. Google OAuth (one-time)

In the Google Cloud console for the OAuth client used by `AUTH_GOOGLE_ID`:

- Add the production redirect URI: `https://<your-domain>/api/auth/callback/google`
- Keep the app restricted to the church Google Workspace. Domain enforcement is
  also done in code (`lib/auth.ts` checks the `hd` claim **and** the verified
  email suffix against `CHURCH_GOOGLE_WORKSPACE_DOMAIN`).

## 2. Vercel project

- Import the repo into Vercel. Framework is auto-detected as Next.js; the
  default `build`/`start` commands are correct — no `vercel.json` needed.
- Set the environment variables below in **Project → Settings → Environment
  Variables** (Production scope). Set secret values in the dashboard — they are
  never committed.

| Variable | Value |
| --- | --- |
| `SUBSPLASH_USE_MOCK` | `false` (serves real Subsplash instead of mock fixtures) |
| `SUBSPLASH_BASE_URL` | `https://core.subsplash.com` |
| `SUBSPLASH_ORG_KEY` | org key (real) |
| `SUBSPLASH_CLIENT_ID` | service client id (real) |
| `SUBSPLASH_CLIENT_SECRET` | service client secret (real) |
| `AUTH_SECRET` | freshly generated, e.g. `openssl rand -base64 32` |
| `AUTH_GOOGLE_ID` | Google OAuth client id |
| `AUTH_GOOGLE_SECRET` | Google OAuth client secret |
| `CHURCH_GOOGLE_WORKSPACE_DOMAIN` | the church Workspace domain |
| `ADMIN_EMAILS` | comma-separated admin emails (`lib/roles.ts`) |
| `NEXT_PUBLIC_APP_NAME` | display name, e.g. `STSA Church Directory` |

`AUTH_TRUST_HOST` is **not** required on Vercel (auto-detected). It **is**
required for any non-Vercel host or a local `next start` — otherwise every page
returns `UntrustedHost` (see `.env.example`).

## 3. Deploy → verify → promote

1. Push a branch / open a PR → CI (`.github/workflows/ci.yml`) runs lint + build.
2. Let Vercel build a **Preview** deployment.
3. On the preview URL, smoke test:
   - Sign in with a real Workspace account; confirm a non-Workspace account is rejected.
   - People and Households load from real Subsplash.
   - As an admin, edit a profile's **campus** and a household's **address**
     (street/city/state/postal) and confirm the changes persist. These are the
     two paths that only exercise against the live API.
   - Confirm a staff (non-admin) session is read-only (edit routes return 403).
4. Promote to **Production** and attach the custom domain.
5. Installability: on the deployed domain the PWA service worker registers
   (disabled in dev by design). Confirm "Add to Home Screen" is offered and the
   offline fallback (`/offline`) shows when disconnected.

## Weekly attendance sync (one staff Mac)

Runs Mondays at 12:00 and imports last Sunday's check-ins for the 3 tracked
series. Background: ADR-0021, "Live-browser automation".

### Setup

1. In the repo, with Node 24: `npm install`.
2. `./scripts/install-attendance-sync.sh` installs both LaunchAgents and opens
   the attendance Chrome.
3. Edit `~/Library/Application Support/stsa-attendance-sync/env` and set
   `APP_BASE_URL` (the production URL) and `ATTENDANCE_IMPORT_TOKEN` (the same
   value as in Vercel).
4. Sign in to `dashboard.subsplash.com` in the attendance Chrome window. Leave
   it open (minimized is fine) and don't use it for anything else: while it
   runs, any program on the Mac can drive it.
5. Check with `npm run sync:weekly -- --dry-run`.

The job runs whatever is checked out in the repo folder. A Mac asleep at noon
runs it on wake; a Mac that is shut down skips that week.

### Notifications

| Message | What to do |
| --- | --- |
| `Done (date). …` | Nothing. Unmatched names show on each series' report page. |
| `… no check-ins` | The dashboard shows 0 for that Sunday. Check Subsplash if that's unexpected. |
| `Sign in to Subsplash …` | Sign in again in that window, then `npm run sync:weekly`. |
| `The attendance Chrome isn't running …` | `./scripts/attendance-chrome.sh`, sign in, then re-run. |
| `Finished with errors … FAILED: <step>` | See the log. If a dashboard step broke, upload by hand from the report page. |

If no notification appears at all, allow notifications for Script Editor in
System Settings → Notifications.

### Reference

- Manual run: `npm run sync:weekly` (`--dry-run`, `--date YYYY-MM-DD`,
  `--series arlington|leesburg|liturgy`). Re-running never duplicates rows.
- Log: `~/Library/Logs/stsa-attendance-sync.log`
- Exports: `~/Library/Application Support/stsa-attendance-sync/exports/`. They
  hold children's names and contacts and are not deleted automatically.
- Run the scheduled job now:
  `launchctl kickstart gui/$(id -u)/org.stsa.attendance-sync`
- Remove: `./scripts/install-attendance-sync.sh --uninstall`

## Known operational notes

- **Cold-start latency (real data).** The Subsplash client walks *all* profile
  and household pages into an in-memory TTL cache (`lib/subsplash.ts`,
  ADR-0004/0009). On Vercel this cache is **per-lambda and cold after each new
  instance**, so the first request to a fresh instance pays the full walk. If
  this is painful in practice, options are a longer TTL or a warmup ping; not a
  launch blocker.
- **Campus write depends on observed data.** Subsplash exposes no
  custom-field-definitions endpoint, so `updateProfile` learns the Campus
  field's definition/revision and dropdown choice ids from real profiles
  (`buildCampusFieldInput`). If a campus value has never appeared on any
  profile, setting it returns HTTP 422 with a clear message rather than a bad
  write.

## Passkeys (ADR-0045)

Run `npm run db:migrate` against the production database to create the
`passkeys` table (`drizzle/0020_passkeys.sql`). Until then, Face ID / Touch ID
setup and sign-in don't work; other sign-in methods are unaffected.

## Monday outreach reminder (ADR-0046)

1. Run `npm run db:migrate` against the production database to create the
   `push_subscriptions` table (`drizzle/0021_push_subscriptions.sql`).
2. Generate keys once with `npx web-push generate-vapid-keys`, and set
   `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT`
   (a `mailto:` address) in Vercel. `CRON_SECRET` must be set too.
3. Redeploy. Volunteers with a class turn the reminder on from My Class or
   Outreach. On iPhone the app has to be on the Home Screen first.
