import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getScope } from "@/lib/viewerScope";
import { hasRoster } from "@/lib/ministryScope";
import { myClasses } from "@/lib/myClass";
import { Sidebar } from "@/components/Sidebar";
import { TabBar } from "@/components/TabBar";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  // Middleware already redirects unauthenticated page requests to /login;
  // this is defense in depth (ADR-0005's spirit), not the primary guard.
  if (!session?.user) {
    redirect("/api/session-ended");
  }

  const [scope, classes] = await Promise.all([getScope(session.user), myClasses(session.user)]);
  const hasClass = classes.length > 0;
  const tabs =
    session.user.role === "admin"
      ? "admin"
      : hasClass && session.user.role === "volunteer"
        ? "class"
        : null;

  return (
    <div className="flex min-h-screen flex-col bg-background lg:flex-row">
      <Sidebar
        user={{
          name: session.user.name ?? session.user.email ?? "Staff",
          role: session.user.role,
          canEmailChildren: session.user.canEmailChildren,
          showClass: hasClass,
          showChildren: scope.childrenView,
          showRoster: hasRoster(scope),
          showAdults: scope.adultView,
        }}
      />
      <main className={`min-w-0 flex-1 px-4 ${tabs ? "pb-24" : "pb-10"} pt-6 sm:px-6 lg:px-11 lg:pb-[60px] lg:pt-9`}>
        {children}
      </main>
      {tabs && <TabBar variant={tabs} />}
    </div>
  );
}
