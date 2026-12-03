import { NextResponse, type NextRequest } from "next/server";
import { auth, signOut } from "@/lib/auth";

// ADR-0033: where pages send someone whose access was withdrawn mid-session.
// Their cookie still looks signed in to middleware, so it has to be cleared
// here before /login will show. A still-valid session is left untouched.
export async function GET(request: NextRequest) {
  const session = await auth();
  if (session?.user) return NextResponse.redirect(new URL("/", request.url));
  await signOut({ redirectTo: "/login" });
}
