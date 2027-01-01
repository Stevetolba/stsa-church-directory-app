// What one viewer may save about one person (ADR-0045).

import type { Session } from "next-auth";
import { isAdultMember } from "./audience";
import { can } from "./permissions";
import { getHousehold, getProfile, profileVisibleToVolunteer } from "./subsplash";
import type { ContactCard } from "./vcard";
import { getScope } from "./viewerScope";

// Null when there's no such person or the viewer may not see them.
export async function contactCardFor(user: Session["user"], profileId: string): Promise<ContactCard | null> {
  if (!can(user, "people.view") && user.role !== "volunteer") return null;
  const profile = await getProfile(profileId);
  if (!profile) return null;

  const { first_name, last_name } = profile;
  const scope = await getScope(user);

  // The same rule as the person page (ADR-0011).
  const fullRecord =
    can(user, "people.view") || (scope.childrenView && (await profileVisibleToVolunteer(profile.id)));
  if (fullRecord) {
    const household = profile.household_id ? await getHousehold(profile.household_id) : null;
    const own = profile.address || profile.address_parts;
    return {
      first_name,
      last_name,
      emails: [profile.email, ...(profile.emails ?? [])],
      phones: [profile.phone_number, ...(profile.phones ?? [])],
      address: own ? profile.address : household?.address,
      address_parts: own ? profile.address_parts : household?.address_parts,
    };
  }

  // The Member Directory shows only these for an adult member (ADR-0037).
  if (scope.adultView && isAdultMember(profile)) {
    return { first_name, last_name, emails: [profile.email], phones: [profile.phone_number] };
  }
  return null;
}
