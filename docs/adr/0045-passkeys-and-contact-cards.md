# 0045. Passkeys for sign-in, and contact card downloads

Status: accepted

## Passkeys

People who are signed in can register their device (Face ID, Touch ID, screen
lock) and later sign in with it. Google and email-code sign-in are unchanged.

We use SimpleWebAuthn with a NextAuth Credentials provider, not NextAuth's
`Passkey` provider: Auth.js still marks that one experimental and not for
production, and it requires a database adapter, which would change how Google
sign-ins are stored.

A passkey proves who someone is, not what they may do. Each passkey sign-in
asks again:

- volunteers, team leads and admins by custom field: Subsplash access fields,
  failing closed if the lookup fails;
- listed admins: still in `ADMIN_EMAILS`;
- learners: still enrolled, and only ever as that learner;
- church Workspace accounts: a Google sign-in within the last 30 days. We can't
  ask Workspace whether an account was disabled, so this bounds how long a
  departed person's device keeps working.

Passkeys are bound to the domain they were registered on.

## Contact cards

`GET /api/profiles/[id]/vcard` returns a `.vcf` under the same visibility rules
as the person page. Someone who only has the Member Directory gets name, email
and phone. Birth dates and care or allergy notes are never included.
