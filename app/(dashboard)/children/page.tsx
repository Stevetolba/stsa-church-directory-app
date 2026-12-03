import { auth } from "@/lib/auth";
import { getFromAddress } from "@/lib/email";
import { can } from "@/lib/permissions";
import { ChildrenPageClient } from "@/components/ChildrenPageClient";

export default async function ChildrenPage() {
  const session = await auth();
  // Layout already redirects unauthenticated requests before this renders,
  // so session.user is present — the fallbacks are defense in depth.
  const user = {
    name: session?.user?.name ?? session?.user?.email ?? "Staff",
    email: session?.user?.email ?? "",
  };
  // ADR-0014/0017/0033: emailing parents and exporting their contacts is for
  // admin/staff and Team Leads — server-enforced in the API routes; this just
  // hides entry points that would 403.
  const canEmailParents = can(session?.user, "email.send");
  const canExport = can(session?.user, "contacts.export");

  return (
    <ChildrenPageClient
      user={user}
      fromAddress={getFromAddress()}
      canEmailParents={canEmailParents}
      canExport={canExport}
    />
  );
}
