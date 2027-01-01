// NextAuth v5 (Auth.js) config — ADR-0001. Staff auth via Google Workspace
// SSO, entirely independent of the Subsplash service token (lib/subsplash.ts).
// ADR-0010 extends this to admit personal-email volunteers as read-only when
// they're flagged for directory access in Subsplash. ADR-0017 further
// extends the jwt callback to elevate a personal-email person to admin, or
// grant the one narrow "email children's parents" permission, based on a
// separate Subsplash DirectoryRole custom field.

import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import type { GoogleProfile } from "next-auth/providers/google";
import type { Role } from "@/types/auth";
import { isAdminEmail, resolveRole } from "./roles";
import { resolveProfileByEmail } from "./subsplash";
import { deriveAccess } from "./access";
import { currentResolution } from "./sessionRefresh";
import { authConfig } from "./auth.config";
import { recordAccessEvent } from "./accessLog";
import { consumeLoginCode } from "./loginCode";
import { verifyLogin } from "./passkeys";
import { recordGoogleSignIn } from "./passkeyStore";

// ADR-0025: learners without a Google account sign in with an emailed
// one-time code. authorize() does all the checking (code valid, unused, and
// the chosen profile is an enrolled Learner), so the callbacks below just
// trust a successful "learner-code" sign-in.
const LEARNER_CODE_PROVIDER = "learner-code";

// ADR-0045: Face ID / Touch ID. authorize() verifies the passkey and re-checks
// access (lib/passkeyAccess.ts).
const PASSKEY_PROVIDER = "passkey";

interface PasskeyUser {
  id: string;
  email: string;
  name: string | null;
  learner: boolean;
  googleVerifiedAt: number | null;
}

const WORKSPACE_DOMAIN = process.env.CHURCH_GOOGLE_WORKSPACE_DOMAIN;

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Google,
    Credentials({
      id: LEARNER_CODE_PROVIDER,
      credentials: { email: {}, code: {}, profileId: {} },
      async authorize(credentials) {
        const { email, code, profileId } = credentials as Record<string, string | undefined>;
        if (!email || !code || !profileId) return null;
        return consumeLoginCode(email, code, profileId);
      },
    }),
    Credentials({
      id: PASSKEY_PROVIDER,
      credentials: { response: {} },
      async authorize(credentials): Promise<PasskeyUser | null> {
        let result;
        try {
          result = await verifyLogin(JSON.parse(String(credentials.response)));
        } catch (err) {
          console.error("Passkey sign-in failed", err);
          return null;
        }
        if (!result) return null;
        const { passkey, allowed } = result;
        const learner = !!passkey.learnerProfileId;
        if (!allowed) {
          await recordAccessEvent({
            email: passkey.email,
            name: passkey.name,
            role: learner ? "learner" : resolveRole(passkey.email),
            eventType: "sign_in_denied",
          });
          return null;
        }
        return {
          id: passkey.learnerProfileId ?? passkey.email,
          email: passkey.email,
          name: passkey.name,
          learner,
          googleVerifiedAt: passkey.googleVerifiedAt?.getTime() ?? null,
        };
      },
    }),
  ],
  // ADR-0010: sessions last 24h. ADR-0033: the jwt callback also re-checks
  // Subsplash access every 15 minutes, so changes don't wait for that.
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 },
  callbacks: {
    async signIn({ profile, account, user }) {
      if (account?.provider === LEARNER_CODE_PROVIDER) {
        await recordAccessEvent({
          email: user.email ?? "",
          name: user.name ?? null,
          role: "learner",
          eventType: "sign_in",
        });
        return true;
      }
      if (account?.provider === PASSKEY_PROVIDER) {
        const { email, name, learner } = user as PasskeyUser;
        await recordAccessEvent({
          email,
          name,
          role: learner ? "learner" : resolveRole(email),
          eventType: "sign_in",
        });
        return true;
      }
      if (!WORKSPACE_DOMAIN) {
        throw new Error("CHURCH_GOOGLE_WORKSPACE_DOMAIN is not configured");
      }
      const email = profile?.email?.toLowerCase();
      const name = (profile as GoogleProfile | undefined)?.name ?? null;
      const emailVerified = (profile as GoogleProfile | undefined)?.email_verified;
      // We trust the email as an identity key (for admin/volunteer matching),
      // so require Google to have verified it. Not logged: without a
      // verified email there's no reliable identity to attribute the
      // attempt to.
      if (!email || !emailVerified) return false;

      // ADR-0016: resolveRole only classifies the email's shape (admin list /
      // workspace domain / neither) — it doesn't itself decide access — so
      // it's safe to compute up front and log against every branch below,
      // including a denial.
      const role = resolveRole(email);

      // Admins may use any Google account (e.g. a personal one).
      if (isAdminEmail(email)) {
        await recordAccessEvent({ email, name, role, eventType: "sign_in" });
        return true;
      }

      // Church staff: workspace-domain account. Keep the hd-claim + suffix
      // defense-in-depth from ADR-0001.
      const hostedDomain = (profile as GoogleProfile | undefined)?.hd;
      if (hostedDomain === WORKSPACE_DOMAIN && email.endsWith(`@${WORKSPACE_DOMAIN}`)) {
        await recordAccessEvent({ email, name, role, eventType: "sign_in" });
        return true;
      }

      // Everyone else: personal email, admitted either the original way
      // (ADR-0010: flagged for read-only directory access), via a
      // Subsplash DirectoryRole of Admin/Team Lead (ADR-0017), or via
      // DirectoryRole "Learner" (ADR-0023: set by the admin's "Invite to
      // training" action on someone with no other access) — any of these
      // is enough to sign in; the jwt callback below works out which role
      // to grant. Fails closed on any lookup error.
      // ADR-0027: resolved by email alone — several profiles can share an
      // email, and the one carrying DirectoryAccess/DirectoryRole is used.
      const resolved = await resolveProfileByEmail(email);
      const grantedByRole =
        resolved.role === "Admin" || resolved.role === "Team Lead" || resolved.role === "Learner";
      const granted = grantedByRole || resolved.hasAccess;
      await recordAccessEvent({ email, name, role, eventType: granted ? "sign_in" : "sign_in_denied" });
      return granted;
    },
    async jwt({ token, account, user }) {
      if (!token.email) return token;

      const passkeyUser = account?.provider === PASSKEY_PROVIDER ? (user as PasskeyUser) : null;
      if (passkeyUser) token.googleVerifiedAt = passkeyUser.googleVerifiedAt;
      if (account?.provider === "google") {
        token.googleVerifiedAt = Date.now();
        try {
          await recordGoogleSignIn(token.email.toLowerCase(), new Date());
        } catch (err) {
          console.error("Could not refresh passkeys", err);
        }
      }

      // ADR-0025: code sign-in already identified the exact profile, so skip
      // the email+name Subsplash lookups below (there's no Google name here).
      if (account?.provider === LEARNER_CODE_PROVIDER || passkeyUser?.learner) {
        token.profileId = user?.id;
        token.role = "learner";
        token.canEmailChildren = false;
        return token;
      }

      // ADR-0033: on later requests, pick up role changes and revocations.
      // Learner sessions are left alone (never widened mid-session), and
      // admin-list/Workspace accounts don't depend on Subsplash.
      if (!account) {
        if (token.role === "learner" || resolveRole(token.email) !== "volunteer") return token;
        const latest = await currentResolution(token.email);
        if (!latest) return token;
        const access = deriveAccess(latest);
        if (!access) return null; // ends the session
        token.role = access.role;
        token.canEmailChildren = access.canEmailChildren;
        token.ministries = latest.teams ?? [];
        return token;
      }

      // ADR-0023: every signed-in person's Subsplash profile id, for the
      // training feature (progress/enrollment are keyed on it, like
      // checkIns.profileId). Best-effort — a lookup failure shouldn't block
      // sign-in for roles that don't need it.
      const resolved = await resolveProfileByEmail(token.email);
      token.profileId = resolved.id;
      token.ministries = resolved.teams ?? [];

      const baseRole = resolveRole(token.email);
      if (baseRole !== "volunteer") {
        token.role = baseRole;
        token.canEmailChildren = false;
        return token;
      }

      // Non-staff, non-admin-by-list: Subsplash's fields decide the tier —
      // see deriveAccess (lib/access.ts). signIn already admitted them, so a
      // failed lookup here falls back to a plain volunteer.
      // A passkey sign-in gets no such fallback: without a lookup there's no session.
      const access =
        deriveAccess(resolved) ?? (passkeyUser ? null : { role: "volunteer" as const, canEmailChildren: false });
      if (!access) return null;
      token.role = access.role;
      token.canEmailChildren = access.canEmailChildren;
      return token;
    },
    async session({ session, token }) {
      const role = token.role as Role | undefined;
      if (role) {
        session.user.role = role;
      }
      session.user.canEmailChildren = !!token.canEmailChildren;
      session.user.ministries = (token.ministries as string[] | undefined) ?? [];
      session.user.profileId = token.profileId as string | undefined;
      session.user.googleVerifiedAt = (token.googleVerifiedAt as number | null | undefined) ?? undefined;
      return session;
    },
  },
});
