import { auth } from "@/lib/auth";
import { getFromAddress } from "@/lib/email";
import { redirect } from "next/navigation";
import { getScope } from "@/lib/viewerScope";
import { ChildrenPageClient } from "@/components/ChildrenPageClient";

export default async function ChildrenPage() {
  const session = await auth();
  // Layout already redirects unauthenticated requests before this renders,
  // so session.user is present — the fallbacks are defense in depth.
  const user = {
    name: session?.user?.name ?? session?.user?.email ?? "Staff",
    email: session?.user?.email ?? "",
  };
  // ADR-0036: view, email and export follow the person's ministries —
  // server-enforced in the API routes; this just hides what would 403.
  const scope = await getScope(session?.user);
  if (session?.user && !scope.childrenView) redirect("/");

  return (
    <ChildrenPageClient
      user={user}
      fromAddress={getFromAddress()}
      canEmailParents={scope.childrenEmail}
      canExport={scope.childrenExport}
      isAdmin={session?.user?.role === "admin"}
    />
  );
}
