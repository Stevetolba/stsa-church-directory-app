// Route protection — redirects unauthenticated requests to /login and
// signed-in staff away from /login. Scoped to page routes; API routes
// (/api/*) enforce their own session/role checks (ADR-0005) rather than
// relying on a middleware redirect, since a redirect isn't a sane response
// to a fetch() call.

import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/lib/auth.config";

const { auth } = NextAuth(authConfig);

// ADR-0011: volunteers are scoped to the Children directory. This is the
// coarse gate — it keeps them off the browse surfaces (the full
// People/Households/Birthdays lists); per-record visibility on the detail
// pages is enforced in those server components. Only the list paths are
// blocked so a volunteer can still reach a child's family via /people/[id]
// and /households/[id], which self-guard. The children-scoped equivalent of
// Birthdays lives inside /children (a view toggle, not a separate route), so
// it isn't blocked here. "/" is intentionally NOT blocked — it renders a
// volunteer-scoped landing page (today's children/youth birthdays + a
// children-only search) instead of the staff/admin one, so a volunteer can
// land there directly rather than being redirected off it. "/reports" is
// also NOT blocked (as of the Sunday School volunteer report access
// change): a volunteer can view it, just scoped to the Sunday School cards
// only — that page and the report/absentees API routes filter which
// series a volunteer sees (lib/reportAccess.ts / requireReportAccess).
const VOLUNTEER_BLOCKED_PATHS = new Set(["/people", "/households", "/birthdays"]);

// ADR-0023: a "learner" (invited to training only, no DirectoryAccess) is
// scoped to /training — everything else in the app (even the volunteer-
// scoped "/" landing page and "/children") assumes at least directory
// read access, which a learner doesn't have.
const LEARNER_ALLOWED_PREFIXES = ["/training", "/login", "/passkeys"];

// Household self-update pages have their own cookie session
// (lib/householdSession.ts) that NextAuth knows nothing about, so they're
// exempt from the staff sign-in redirect; each page checks that cookie itself.
const HOUSEHOLD_PREFIX = "/household-update";

export default auth((req) => {
  if (req.nextUrl.pathname.startsWith(HOUSEHOLD_PREFIX)) return NextResponse.next();

  const isLoggedIn = !!req.auth;
  const isLoginPage = req.nextUrl.pathname.startsWith("/login");

  if (!isLoggedIn && !isLoginPage) {
    return NextResponse.redirect(new URL("/login", req.nextUrl.origin));
  }
  if (isLoggedIn && isLoginPage) {
    return NextResponse.redirect(new URL("/", req.nextUrl.origin));
  }

  if (isLoggedIn && req.auth?.user?.role === "learner") {
    const allowed = LEARNER_ALLOWED_PREFIXES.some((p) => req.nextUrl.pathname.startsWith(p));
    if (!allowed) {
      return NextResponse.redirect(new URL("/training", req.nextUrl.origin));
    }
  }

  if (isLoggedIn && VOLUNTEER_BLOCKED_PATHS.has(req.nextUrl.pathname)) {
    // authConfig's session callback (lib/auth.config.ts) projects the same
    // `role` the full config's jwt callback already resolved and embedded in
    // the token — including a Subsplash DirectoryRole elevation to admin
    // (ADR-0017), which a plain email-shape check here couldn't see. Only
    // redirect when we positively identify a non-admin/staff role: this gate
    // is UX/defense-in-depth, and the real enforcement is the API 403
    // (requireStaffOrAdmin) plus the detail-page guards — so if role is
    // somehow absent we let the request through rather than risk bouncing a
    // staff/admin, and the hard guards still protect the data.
    const role = req.auth?.user?.role;
    if (role && role !== "admin" && role !== "staff") {
      return NextResponse.redirect(new URL("/children", req.nextUrl.origin));
    }
  }

  return NextResponse.next();
});

export const config = {
  // Excludes API routes, Next internals, and any request for a static file
  // (anything with a dot in the path, e.g. /stsa-logo.png, /favicon.ico) —
  // public assets must never redirect to /login (breaks next/image, which
  // internally fetches them and got the login page back instead).
  matcher: ["/((?!api|_next/static|_next/image|.*\\..*).*)"],
};
