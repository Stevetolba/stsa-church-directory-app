import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getFromAddress } from "@/lib/email";
import { getScope } from "@/lib/viewerScope";
import { AdultDirectoryClient } from "@/components/AdultDirectoryClient";

// ADR-0037: re-enforced by /api/directory; the redirect just avoids an empty page.
export default async function DirectoryPage() {
  const session = await auth();
  const scope = await getScope(session?.user);
  if (!scope.adultView) redirect("/");

  const user = {
    name: session?.user?.name ?? session?.user?.email ?? "Team Lead",
    email: session?.user?.email ?? "",
  };
  return (
    <AdultDirectoryClient
      user={user}
      fromAddress={getFromAddress()}
      canEmail={scope.adultEmail}
      canExport={scope.adultExport}
      isAdmin={session?.user?.role === "admin"}
    />
  );
}
