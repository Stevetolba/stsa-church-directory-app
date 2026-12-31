import { recordAccessEvent } from "@/lib/accessLog";
import { churchTodayKey } from "@/lib/churchTime";
import { mayFollowUp } from "@/lib/followUpAccess";
import { canDeleteFollowUp, canEditFollowUp } from "@/lib/followUpRules";
import { listFollowUps } from "@/lib/followUps";
import { tierOf } from "@/lib/permissions";
import { FollowUpLog } from "./FollowUpLog";
import type { Session } from "next-auth";
import type { Profile } from "@/types/profile";

// ADR-0043: renders a child's log for those allowed to see it, else nothing.
export async function FollowUpSection({ user, child }: { user: Session["user"]; child: Profile }) {
  if (!user.email || !(await mayFollowUp(user, child))) return null;
  let entries;
  try {
    entries = await listFollowUps(child.id);
  } catch (err) {
    // Keeps the rest of the page working if the table isn't there yet.
    console.error("Failed to load follow-ups", err);
    return null;
  }
  await recordAccessEvent({
    email: user.email,
    name: user.name ?? null,
    role: user.role,
    eventType: "directory_read",
    resource: "follow-up-log",
  });
  const tier = tierOf(user);
  return (
    <FollowUpLog
      childProfileId={child.id}
      today={churchTodayKey()}
      entries={entries.map((e) => ({
        id: e.id,
        authorName: e.authorName,
        contactedOn: e.contactedOn,
        kind: e.kind,
        note: e.note,
        canEdit: canEditFollowUp(e, user.email!),
        canDelete: canDeleteFollowUp(e, user.email!, tier),
      }))}
    />
  );
}
