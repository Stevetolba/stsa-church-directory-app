import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { MinistrySettings } from "@/components/MinistrySettings";

// ADR-0035: admin-only. requireAdmin() on /api/admin/ministries is the real
// guard; this redirect avoids landing on a page that would only 403.
export default async function MinistrySettingsPage() {
  const session = await auth();
  if (session?.user?.role !== "admin") redirect("/");

  return <MinistrySettings />;
}
