import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { tierOf } from "@/lib/permissions";
import { getFromAddress } from "@/lib/email";
import { getScope } from "@/lib/viewerScope";
import { hasRoster } from "@/lib/ministryScope";
import { VolunteersPageClient } from "@/components/VolunteersPageClient";

// Admins read and change the whole roster; others read their own ministries'
// (ADR-0036). Re-enforced by the /api/volunteers routes — this redirect just
// keeps everyone else from landing on an empty page.
export default async function VolunteersPage() {
  const session = await auth();
  const scope = await getScope(session?.user);
  if (!hasRoster(scope)) redirect("/");

  return (
    <VolunteersPageClient
      isAdmin={session?.user?.role === "admin"}
      mayAssignClasses={["admin", "team_lead"].includes(tierOf(session?.user) ?? "")}
      exportTeams={scope.rosterExportTeams}
      emailTeams={scope.emailTeams}
      user={{
        name: session?.user?.name ?? session?.user?.email ?? "Staff",
        email: session?.user?.email ?? "",
      }}
      fromAddress={getFromAddress()}
    />
  );
}
