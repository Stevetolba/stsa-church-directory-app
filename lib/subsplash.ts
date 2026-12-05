// Server-only Subsplash client. SUBSPLASH_USE_MOCK (default true) selects
// between the mock fixtures (lib/mockData.ts) and real Subsplash calls —
// see the tech spec's "mock data first, wire the real API last" build
// strategy and ADR-0004's amendment for why filtering happens here rather
// than via Subsplash query params. ADR-0009 covers the caching below — the
// real org has thousands of profiles, so walking every page on every
// request (as ADR-0004 originally did) is a 15-40s production-breaking
// cost; caching the walk is what makes that approach viable at real scale.

import { revalidateTag, unstable_cache } from "next/cache";
import type { Campus, DirectoryRole, HouseholdRole, MemberStatus, Profile } from "@/types/profile";
import type { Household, HouseholdAddress } from "@/types/household";
import { getServiceToken } from "./subsplashToken";
import { mockHouseholds, mockProfiles } from "./mockData";
import { formatAddressParts, householdCampus, householdMemberType, parseAddressString } from "./household";
import { MAX_GRADE_VALUE, MIN_GRADE_VALUE, gradeLabelForValue, gradeValueForGraduationYear } from "./grades";
import { calculateAge } from "./age";
import { matchesBirthdayRange, type BirthdayRange } from "./birthdays";
import { eq } from "drizzle-orm";
import { getDb, isDbConfigured } from "./db";
import { customFieldMetaCache } from "./db/schema";

const USE_MOCK_DATA = process.env.SUBSPLASH_USE_MOCK !== "false";
const BASE_URL = process.env.SUBSPLASH_BASE_URL ?? "https://core.subsplash.com";
const ORG_KEY = process.env.SUBSPLASH_ORG_KEY;
const DEFAULT_PAGE_SIZE = 25;
const MAX_SUBSPLASH_PAGE_SIZE = 100;
// Safety cap on how many Subsplash pages we'll walk to build an in-memory
// working set for search/filter (ADR-0004 amendment). At 100/page this is
// 20,000 profiles — the real org already has ~7,900, so this has real
// headroom rather than comfortable-in-theory headroom.
const MAX_SUBSPLASH_PAGES = 200;
// A pageSize to pass to searchProfiles/searchChildren when a caller wants
// literally every match, not one page of them (a roster-vs-check-ins join,
// a full-directory export, …). Matches the walk's own ceiling above, so it
// can never itself become a second, smaller silent-truncation cap — a fixed
// pageSize: 5000 here once did exactly that once the org passed 5,000
// profiles (see lib/attendanceImport.ts's buildProfileLookup for the
// confirmed-against-real-data version of this bug).
export const FULL_ROSTER_PAGE_SIZE = MAX_SUBSPLASH_PAGES * MAX_SUBSPLASH_PAGE_SIZE;
// ADR-0009: how long the full profiles/households walk is cached before
// Subsplash is re-queried. A staff directory doesn't need real-time
// freshness; this trades a few minutes of staleness for not re-fetching
// thousands of records on every page view.
const CACHE_REVALIDATE_SECONDS = 300;

// --- Raw Subsplash response shapes (only the fields we consume) ---

interface RawCustomFieldValue {
  // revision_id + type are present on reads and required when writing the
  // field back (openapi.yaml → CustomFieldValueInput) — used by the Campus
  // write path below, since there's no custom-field-definitions endpoint to
  // look them up directly.
  custom_field_definition: { id: string; name: string; revision_id?: string; type?: string };
  // Confirmed against the live org: multi-select fields (e.g. Campus) use
  // `choices` (array), not the singular `choice` this originally assumed
  // — every campus lookup silently returned undefined as a result.
  value: {
    text?: string;
    date?: string;
    choice?: { id: string; name: string };
    choices?: { id: string; name: string }[];
  };
}

interface RawMembershipStatusChange {
  status: "visitor" | "newcomer" | "regular_attender" | "member" | "former_attender" | null;
}

interface RawHouseholdEmbed {
  id: string;
  name: string;
}

interface RawProfile {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  emails?: { email: string }[];
  phone_number?: { significant: string; country: { calling_code: string; region_code: string } };
  phones?: { phone: string }[];
  date_of_birth?: string | null;
  gender?: string;
  marital_status?: string;
  household_role?: "guardian" | "parent" | "child" | "other" | "unknown";
  academic_grade?: { name: string; value: number } | null;
  graduation_year?: number | null;
  baptism_date?: string | null;
  // Plain top-level string field (openapi.yaml → Profile, maxLength 1500).
  // care_notes is Subsplash's built-in child notes field (ADR-0030). A legacy
  // VOLUNTEERNOTES custom field (ADR-0020) is still read as a fallback.
  allergy_notes?: string | null;
  care_notes?: string | null;
  custom_fields?: RawCustomFieldValue[];
  // Lifecycle status (active/archived/merged/gdpr/fraud) — distinct from the
  // membership status in `_embedded.latest-membership-status-change`. Only
  // consumed by hasDirectoryAccess() to avoid granting access via a
  // non-active profile.
  status?: string;
  created_at: string;
  updated_at: string;
  _embedded?: {
    household?: RawHouseholdEmbed;
    "latest-membership-status-change"?: RawMembershipStatusChange;
    photo?: { _links?: { self?: { href: string } } };
    // A profile's own linked address, independent of the household's
    // (openapi.yaml → ProfileRequest._embedded.address). Most profiles don't
    // have one set — display code falls back to the household's address.
    address?: RawAddress;
  };
}

interface RawAddress {
  street?: string;
  city?: string;
  state?: string;
  postal_code?: string;
}

interface RawHousehold {
  id: string;
  name: string;
  primary_email?: string;
  primary_phone?: string;
  status?: string;
  created_at: string;
  updated_at: string;
  _embedded?: { members?: RawProfile[]; address?: RawAddress };
}

interface HalCollection<T> {
  count: number;
  total: number;
  _links?: { next?: { href: string } };
  _embedded: Record<string, T[]>;
}

// --- Fetch helper (real mode only) ---

// scopeToOrg defaults to true for the People/Households endpoints, which
// require an explicit filter[org_key] on every request. The Events endpoints
// (/events/v2/*) reject that filter outright — confirmed against the live API
// ("filter not allowed: org_key") — because a client_credentials token is
// already minted for one org, so events are scoped implicitly by the token.
// Callers on that family must pass { scopeToOrg: false }.
export async function subsplashFetch<T>(
  path: string,
  opts: { scopeToOrg?: boolean } = {}
): Promise<T> {
  const scopeToOrg = opts.scopeToOrg ?? true;
  if (scopeToOrg && !ORG_KEY) {
    throw new Error("Missing SUBSPLASH_ORG_KEY — required as filter[org_key] on every request.");
  }
  const token = await getServiceToken();
  let url = `${BASE_URL}${path}`;
  if (scopeToOrg) {
    const separator = path.includes("?") ? "&" : "?";
    url += `${separator}filter[org_key]=${ORG_KEY}`;
  }
  const res = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    throw new Error(`Subsplash API error: ${res.status} ${path}`);
  }
  return res.json() as Promise<T>;
}

// Subsplash explains a 400/403/422 in the response body; keep a short, secret-free
// version of it so an admin sees why a write was refused, not just the status.
async function apiErrorDetail(res: Response): Promise<string> {
  try {
    const text = (await res.text()).trim();
    if (!text) return "";
    let detail = text;
    try {
      const json = JSON.parse(text) as Record<string, unknown>;
      const first = Array.isArray(json.errors) ? (json.errors[0] as Record<string, unknown> | undefined) : undefined;
      const pick = (o: Record<string, unknown> | undefined) =>
        o && (o.detail ?? o.message ?? o.title ?? o.error ?? o.description);
      const msg = pick(first) ?? pick(json);
      if (typeof msg === "string") detail = msg;
    } catch {
      /* not JSON: use the raw text */
    }
    return ` — ${detail.replace(/\s+/g, " ").slice(0, 300)}`;
  } catch {
    return "";
  }
}

// For following a HAL `_links.next.href` returned by a collection response
// (e.g. ListEventsV2, which — unlike ListProfiles — declares no page[]/filter[]
// query parameters at all, so pagination must be done by following `next`
// rather than constructing page[number]/page[size] ourselves). The href is
// already a complete continuation URL (org_key and all), so it's fetched
// as-is rather than through subsplashFetch, which would re-append org_key.
export async function subsplashFetchHref<T>(href: string): Promise<T> {
  const token = await getServiceToken();
  const url = href.startsWith("http") ? href : `${BASE_URL}${href}`;
  const res = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    throw new Error(`Subsplash API error: ${res.status} ${href}`);
  }
  return res.json() as Promise<T>;
}

// --- Mapping: Subsplash's raw shapes -> our app types ---

const MEMBERSHIP_STATUS_MAP: Record<string, MemberStatus> = {
  visitor: "Visitor",
  newcomer: "Newcomer",
  regular_attender: "Regular Attendee",
  member: "Member",
  former_attender: "Former Attender",
};

const CAMPUS_FIELD_NAME = "campus";

// Volunteer roster fields. "Ministry" is shown as "Team" and "Ministry Role"
// as "Role" in the UI; both are multi-select (checkbox) fields in Subsplash.
// Names are configurable like the other custom fields here.
//
// Subsplash caps how many choices one field can hold, so Team can overflow
// into further fields (ADR-0032): a comma-separated list, read as one. A
// listed field that doesn't exist yet is simply ignored.
export const MINISTRY_FIELD_NAMES = (process.env.SUBSPLASH_MINISTRY_FIELD_NAME || "Ministry,Ministry 2")
  .split(",")
  .map((n) => n.trim().toLowerCase())
  .filter(Boolean);
export const MINISTRY_ROLE_FIELD_NAME = (process.env.SUBSPLASH_MINISTRY_ROLE_FIELD_NAME ?? "Ministry Role")
  .trim()
  .toLowerCase();

// ADR-0010: the custom field a church admin sets in Subsplash to grant a
// personal-email volunteer read-only access. Name is configurable so the
// church can call it whatever they like without a code change. Default
// matches this org's actual field name — one word, no space, same
// convention as DirectoryRole/VOLUNTEERNOTES below — so a deployment
// missing the SUBSPLASH_ACCESS_FIELD_NAME override still resolves correctly
// instead of silently never matching any profile's custom field.
const ACCESS_FIELD_NAME = (process.env.SUBSPLASH_ACCESS_FIELD_NAME ?? "DirectoryAccess")
  .trim()
  .toLowerCase();

// Affirmative values that count as "access granted", covering the likely
// Subsplash field types: Yes/No or single-select ("Yes"), or a checkbox
// (which tends to serialize as "true"/"1"). Anything else (incl. "No",
// empty, or an unset field) means no access.
const ACCESS_GRANTED_VALUES = new Set(["yes", "y", "true", "1", "granted", "checked", "on"]);

// ADR-0017: the custom field a church admin sets in Subsplash to elevate a
// personal-email person beyond the default volunteer tier. Name is
// configurable for the same reason ACCESS_FIELD_NAME is.
const ROLE_FIELD_NAME = (process.env.SUBSPLASH_ROLE_FIELD_NAME ?? "DirectoryRole")
  .trim()
  .toLowerCase();

// ADR-0020 (superseded by ADR-0030 for writes): the legacy custom field that
// once held a child's care/safety notes. Only read now, as a fallback for a
// profile whose built-in care_notes is empty.
const NOTES_FIELD_NAME = (process.env.SUBSPLASH_NOTES_FIELD_NAME ?? "VOLUNTEERNOTES")
  .trim()
  .toLowerCase();

const DIRECTORY_ROLE_VALUES: DirectoryRole[] = ["Admin", "Team Lead", "Volunteer", "Learner"];

function normalizeDirectoryRole(value: string | undefined): DirectoryRole | undefined {
  if (!value) return undefined;
  const needle = value.trim().toLowerCase();
  return DIRECTORY_ROLE_VALUES.find((v) => v.toLowerCase() === needle);
}

function extractCustomFieldValue(field: RawCustomFieldValue): string | undefined {
  if (field.value.choices?.length) {
    return field.value.choices.map((c) => c.name).join(", ");
  }
  return field.value.choice?.name ?? field.value.text;
}

// Every selected choice name on a custom field (checkbox → choices, dropdown
// → choice). Empty when the field is absent or unset.
function extractChoiceNames(field: RawCustomFieldValue | undefined): string[] {
  if (!field) return [];
  if (field.value.choices?.length) return field.value.choices.map((c) => c.name);
  return field.value.choice ? [field.value.choice.name] : [];
}

function extractTeams(customFields: RawCustomFieldValue[] | undefined): string[] {
  const names = MINISTRY_FIELD_NAMES.flatMap((n) => extractChoiceNames(findGenericField(customFields, n)));
  return Array.from(new Set(names));
}

function findCampusField(
  customFields: RawCustomFieldValue[] | undefined
): RawCustomFieldValue | undefined {
  return customFields?.find(
    (f) => f.custom_field_definition.name.trim().toLowerCase() === CAMPUS_FIELD_NAME
  );
}

function extractCampuses(customFields: RawCustomFieldValue[] | undefined): Campus[] {
  const field = findCampusField(customFields);
  // A profile can have multiple campus choices selected at once (confirmed
  // against the live org) — our model only supports one, so pick the first
  // recognized value rather than requiring an exact single-choice match.
  const choiceNames =
    field?.value.choices?.map((c) => c.name) ?? (field?.value.choice ? [field.value.choice.name] : []);
  return choiceNames.filter((v): v is Campus => v === "Arlington" || v === "Leesburg");
}

// The Campus custom field's write metadata (definition id, revision id, and
// dropdown choice ids), learned from real profile data since Subsplash has
// no custom-field-definitions endpoint to look it up directly.
interface CampusFieldMeta {
  definitionId: string;
  revisionId?: string;
  type?: string;
  // Campus reads back as a `choices` array (multi-select) on the live org —
  // writes (type `checkbox`) must send `value.choices`, not a single `choice`.
  multi?: boolean;
  choiceIds: Partial<Record<Campus, string>>;
}

function mergeCampusFieldMeta(
  existing: CampusFieldMeta | null,
  field: RawCustomFieldValue
): CampusFieldMeta {
  const def = field.custom_field_definition;
  const meta: CampusFieldMeta = existing ?? { definitionId: def.id, choiceIds: {} };
  meta.definitionId = def.id;
  if (def.revision_id) meta.revisionId = def.revision_id;
  if (def.type) meta.type = def.type;
  if (def.type === "checkbox" || def.type === "multiple_choice" || Array.isArray(field.value.choices)) meta.multi = true;
  const choices = field.value.choices?.length
    ? field.value.choices
    : field.value.choice
      ? [field.value.choice]
      : [];
  for (const choice of choices) {
    if (choice.name === "Arlington" || choice.name === "Leesburg") {
      meta.choiceIds[choice.name] = choice.id;
    }
  }
  return meta;
}

// A dropdown campus field needs the target choice's id; a text field just
// takes the name. We treat the field as a dropdown when the definition says
// so or when we've observed any choice value for it.
function campusUsesChoices(meta: CampusFieldMeta): boolean {
  return meta.type === "dropdown" || Object.keys(meta.choiceIds).length > 0;
}

// Same write-metadata problem as Campus (no custom-field-definitions
// endpoint), for the DirectoryAccess field instead — see ADR-0010. The field
// may be a Yes/No dropdown (choiceIds populated) or a plain text/checkbox
// field (choiceIds stays empty), mirroring campusUsesChoices below.
interface AccessFieldMeta {
  definitionId: string;
  revisionId?: string;
  type?: string;
  choiceIds: Partial<Record<"Yes" | "No", string>>;
}

function mergeAccessFieldMeta(
  existing: AccessFieldMeta | null,
  field: RawCustomFieldValue
): AccessFieldMeta {
  const def = field.custom_field_definition;
  const meta: AccessFieldMeta = existing ?? { definitionId: def.id, choiceIds: {} };
  meta.definitionId = def.id;
  if (def.revision_id) meta.revisionId = def.revision_id;
  if (def.type) meta.type = def.type;
  const choices = field.value.choices?.length
    ? field.value.choices
    : field.value.choice
      ? [field.value.choice]
      : [];
  for (const choice of choices) {
    if (choice.name === "Yes" || choice.name === "No") {
      meta.choiceIds[choice.name] = choice.id;
    }
  }
  return meta;
}

function accessFieldUsesChoices(meta: AccessFieldMeta): boolean {
  return meta.type === "dropdown" || Object.keys(meta.choiceIds).length > 0;
}

// Same write-metadata problem as Campus/DirectoryAccess (no custom-field-
// definitions endpoint), for the DirectoryRole field instead — see ADR-0017.
interface RoleFieldMeta {
  definitionId: string;
  revisionId?: string;
  type?: string;
  choiceIds: Partial<Record<DirectoryRole, string>>;
}

function mergeRoleFieldMeta(existing: RoleFieldMeta | null, field: RawCustomFieldValue): RoleFieldMeta {
  const def = field.custom_field_definition;
  const meta: RoleFieldMeta = existing ?? { definitionId: def.id, choiceIds: {} };
  meta.definitionId = def.id;
  if (def.revision_id) meta.revisionId = def.revision_id;
  if (def.type) meta.type = def.type;
  const choices = field.value.choices?.length
    ? field.value.choices
    : field.value.choice
      ? [field.value.choice]
      : [];
  for (const choice of choices) {
    const normalized = normalizeDirectoryRole(choice.name);
    if (normalized) meta.choiceIds[normalized] = choice.id;
  }
  return meta;
}

function roleFieldUsesChoices(meta: RoleFieldMeta): boolean {
  return meta.type === "dropdown" || Object.keys(meta.choiceIds).length > 0;
}

function formatPhone(phone: RawProfile["phone_number"]): string | undefined {
  if (!phone) return undefined;
  const digits = phone.significant;
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return `${phone.country.calling_code} ${digits}`;
}

export function mapProfile(raw: RawProfile): Profile {
  const statusRaw = raw._embedded?.["latest-membership-status-change"]?.status;
  const household = raw._embedded?.household;
  const address_parts = mapAddressParts(raw._embedded?.address);
  const campuses = extractCampuses(raw.custom_fields);

  return {
    id: raw.id,
    first_name: raw.first_name,
    last_name: raw.last_name,
    email: raw.email,
    emails: raw.emails?.map((e) => e.email),
    phone_number: formatPhone(raw.phone_number),
    phones: raw.phones?.map((p) => p.phone),
    date_of_birth: raw.date_of_birth ?? undefined,
    gender: raw.gender,
    marital_status: raw.marital_status,
    household_id: household?.id,
    household_name: household?.name,
    household_role: raw.household_role,
    academic_grade: raw.academic_grade?.name,
    academic_grade_value: raw.academic_grade?.value,
    graduation_year: raw.graduation_year ?? undefined,
    status: statusRaw ? MEMBERSHIP_STATUS_MAP[statusRaw] : "Visitor",
    campus: campuses[0],
    campuses: campuses.length ? campuses : undefined,
    directory_access: extractDirectoryAccess(raw.custom_fields),
    directory_role: extractDirectoryRole(raw.custom_fields),
    teams: extractTeams(raw.custom_fields),
    ministry_roles: extractChoiceNames(findGenericField(raw.custom_fields, MINISTRY_ROLE_FIELD_NAME)),
    address: formatAddressParts(address_parts),
    address_parts,
    baptism_date: raw.baptism_date ?? undefined,
    allergy_notes: raw.allergy_notes ?? undefined,
    care_notes: raw.care_notes ?? extractCareNotes(raw.custom_fields),
    photo_url: raw._embedded?.photo?._links?.self?.href,
    custom_fields: raw.custom_fields?.map((f) => ({
      id: f.custom_field_definition.id,
      label: f.custom_field_definition.name,
      value: extractCustomFieldValue(f) ?? "",
    })),
    created_at: raw.created_at,
    updated_at: raw.updated_at,
  };
}

function mapAddressParts(address: RawAddress | undefined): HouseholdAddress | undefined {
  if (!address) return undefined;
  const parts: HouseholdAddress = {
    street: address.street,
    city: address.city,
    state: address.state,
    postal_code: address.postal_code,
  };
  return Object.values(parts).some(Boolean) ? parts : undefined;
}

function mapHousehold(raw: RawHousehold): Household {
  const address_parts = mapAddressParts(raw._embedded?.address);
  return {
    id: raw.id,
    name: raw.name,
    primary_email: raw.primary_email,
    primary_phone: raw.primary_phone,
    address: formatAddressParts(address_parts),
    address_parts,
    status: raw.status,
    members: raw._embedded?.members?.map(mapProfile),
    created_at: raw.created_at,
    updated_at: raw.updated_at,
  };
}

// --- Real-mode: walk Subsplash's pages to build a working set ---
// Subsplash can't filter by search text, membership status, or custom
// fields (ADR-0004 amendment), so we fetch what it can page/sort for us
// and filter here.

// ADR-0009 (amended): cache each page individually via unstable_cache
// rather than a plain in-memory variable. A plain module-level cache
// doesn't survive across Vercel serverless invocations — confirmed in
// production ("still there is API latency" after the first cache
// implementation shipped) — whereas unstable_cache's Data Cache does.
// Caching the *whole* mapped profiles list in one entry was tried first
// and rejected: it's ~3MB at this org's size, over unstable_cache's 2MB
// per-entry limit. Caching per-page (each ~70KB) stays well under that.
const getCachedProfilePage = unstable_cache(
  async (page: number) => {
    const data = await subsplashFetch<HalCollection<RawProfile>>(
      `/people/v1/profiles?sort=last_name&page[number]=${page}&page[size]=${MAX_SUBSPLASH_PAGE_SIZE}&include=latest-membership-status-change,address`
    );
    return data._embedded.profiles.map(mapProfile);
  },
  ["subsplash-profiles-page"],
  { revalidate: CACHE_REVALIDATE_SECONDS, tags: ["subsplash-profiles"] }
);

async function getCachedProfiles(): Promise<Profile[]> {
  const profiles: Profile[] = [];
  // Pages are fetched in parallel batches: a cold cache (e.g. right after a
  // write evicts it) is otherwise dozens of sequential round trips.
  const BATCH = 6;
  walk: for (let start = 1; start <= MAX_SUBSPLASH_PAGES; start += BATCH) {
    const pages = Array.from({ length: Math.min(BATCH, MAX_SUBSPLASH_PAGES - start + 1) }, (_, i) => start + i);
    const results = await Promise.all(pages.map((n) => getCachedProfilePage(n)));
    for (const pageProfiles of results) {
      profiles.push(...pageProfiles);
      if (pageProfiles.length < MAX_SUBSPLASH_PAGE_SIZE) break walk;
    }
  }
  // mapProfile's household_name comes from a `household` embed that no
  // profile fetch actually requests (confirmed against the live org: it's
  // always undefined without it), so it's joined in here from the separately
  // cached households walk instead — one place, so every caller of
  // getCachedProfiles/allProfiles (searchProfiles, searchChildren, household
  // grouping in check-in, etc.) gets a real name instead of falling back to
  // the person's own name.
  const households = await getCachedHouseholds();
  const nameByHouseholdId = new Map(households.map((h) => [h.id, h.name]));
  return profiles.map((p) =>
    p.household_id && nameByHouseholdId.has(p.household_id)
      ? { ...p, household_name: nameByHouseholdId.get(p.household_id) }
      : p
  );
}

// Households (without embedded members — see listHouseholds) map to a much
// smaller payload than profiles, comfortably under the 2MB limit as one
// entry, so this doesn't need per-page chunking.
const getCachedHouseholds = unstable_cache(
  async () => {
    const households: Household[] = [];
    for (let page = 1; page <= MAX_SUBSPLASH_PAGES; page++) {
      // include=address: same stub-by-default issue as members — without
      // it, household.address is always undefined even when a real
      // address exists (confirmed against the live org).
      const data = await subsplashFetch<HalCollection<RawHousehold>>(
        `/people/v1/households?sort=name&page[number]=${page}&page[size]=${MAX_SUBSPLASH_PAGE_SIZE}&include=address`
      );
      households.push(...data._embedded.households.map(mapHousehold));
      if (households.length >= data.total || data._embedded.households.length < MAX_SUBSPLASH_PAGE_SIZE) {
        break;
      }
    }
    return households;
  },
  ["subsplash-all-households"],
  { revalidate: CACHE_REVALIDATE_SECONDS, tags: ["subsplash-households"] }
);

// ADR-0010-adjacent: like ACCESS_FIELD_NAME, there's no custom-field-
// definitions endpoint to look up the Campus field's write metadata
// (definition id, revision id, dropdown choice ids), so we learn it by
// sampling real profile data — one page (not the full profiles walk),
// cached via unstable_cache so it survives across serverless invocations
// the same way the profiles/households caches do (see ADR-0009's revision
// note on why a plain module variable doesn't).
const getCampusFieldMetaCached = unstable_cache(
  async (): Promise<CampusFieldMeta | null> => {
    const data = await subsplashFetch<HalCollection<RawProfile>>(
      `/people/v1/profiles?page[number]=1&page[size]=${MAX_SUBSPLASH_PAGE_SIZE}`
    );
    let meta: CampusFieldMeta | null = null;
    for (const raw of data._embedded.profiles) {
      const field = findCampusField(raw.custom_fields);
      if (field) meta = mergeCampusFieldMeta(meta, field);
    }
    return meta;
  },
  ["subsplash-campus-field-meta"],
  { revalidate: CACHE_REVALIDATE_SECONDS, tags: ["subsplash-campus-meta"] }
);

// Same sampling approach as getCampusFieldMetaCached, for the DirectoryAccess
// field's write metadata.
const getAccessFieldMetaCached = unstable_cache(
  async (): Promise<AccessFieldMeta | null> => {
    const data = await subsplashFetch<HalCollection<RawProfile>>(
      `/people/v1/profiles?page[number]=1&page[size]=${MAX_SUBSPLASH_PAGE_SIZE}`
    );
    let meta: AccessFieldMeta | null = null;
    for (const raw of data._embedded.profiles) {
      const field = findAccessField(raw.custom_fields);
      if (field) meta = mergeAccessFieldMeta(meta, field);
    }
    return meta;
  },
  ["subsplash-access-field-meta"],
  { revalidate: CACHE_REVALIDATE_SECONDS, tags: ["subsplash-access-meta"] }
);

// Same sampling approach as getAccessFieldMetaCached, for the DirectoryRole
// field's write metadata (ADR-0017).
const getRoleFieldMetaCached = unstable_cache(
  async (): Promise<RoleFieldMeta | null> => {
    const data = await subsplashFetch<HalCollection<RawProfile>>(
      `/people/v1/profiles?page[number]=1&page[size]=${MAX_SUBSPLASH_PAGE_SIZE}`
    );
    let meta: RoleFieldMeta | null = null;
    for (const raw of data._embedded.profiles) {
      const field = findRoleField(raw.custom_fields);
      if (field) meta = mergeRoleFieldMeta(meta, field);
    }
    return meta;
  },
  ["subsplash-role-field-meta"],
  { revalidate: CACHE_REVALIDATE_SECONDS, tags: ["subsplash-role-meta"] }
);

// --- In-memory search/filter/paginate (shared by mock and real modes) ---

export interface SearchProfilesParams {
  search?: string;
  status?: MemberStatus[];
  campus?: Campus[];
  gradeFrom?: number;
  gradeTo?: number;
  // Currently only surfaced on the Children page — computed from
  // date_of_birth (see lib/age.ts), independent of gradeFrom/gradeTo so
  // either can be used alone or combined.
  ageFrom?: number;
  ageTo?: number;
  sortBy?: "first_name" | "last_name" | "updated_at" | "created_at";
  page?: number;
  pageSize?: number;
  // Once search text matches a profile, also include every other member of
  // that profile's household — so searching a parent's own name/email/phone
  // surfaces their kids too, not just the profile whose own fields matched.
  // Opt-in (defaults off) so the People/Children directory pages, which
  // share this function, keep their existing per-profile-only matching.
  // Expanded members still have to pass the other (non-text) filters below.
  expandHouseholds?: boolean;
  // Restricts results to adults who have at least one child in their
  // household matching this criteria — mirrors Subsplash's own People-page
  // "Adults with children in [Grade/Age/All]" filter. Independent of
  // gradeFrom/gradeTo/ageFrom/ageTo above, which filter by the *profile's
  // own* grade/age rather than a household child's.
  withChildren?: ChildrenFilter;
  // Subsplash-style People filters: Gender / Marital status are multi-select
  // (values are Subsplash's lowercase enums, e.g. "male", "married");
  // birthday matches month/day against the church's current date.
  gender?: string[];
  maritalStatus?: string[];
  birthday?: BirthdayRange;
  // Volunteer roster: Team (Ministry) / Role (Ministry Role) multi-selects,
  // match-any within each; volunteersOnly keeps people with a team or role.
  teams?: string[];
  ministryRoles?: string[];
  volunteersOnly?: boolean;
}

export type ChildrenFilterMode = "grade" | "age" | "all";

export interface ChildrenFilter {
  mode: ChildrenFilterMode;
  gradeFrom?: number;
  gradeTo?: number;
  ageFrom?: number;
  ageTo?: number;
}

function matchesChildrenFilter(child: Profile, filter: ChildrenFilter): boolean {
  if (filter.mode === "all") return true;
  if (filter.mode === "grade") {
    if (child.academic_grade_value === undefined) return false;
    const lower = filter.gradeFrom ?? MIN_GRADE_VALUE;
    const upper = filter.gradeTo ?? MAX_GRADE_VALUE;
    return child.academic_grade_value >= lower && child.academic_grade_value <= upper;
  }
  const age = child.date_of_birth ? calculateAge(child.date_of_birth) : null;
  if (age === null) return false;
  return (
    (filter.ageFrom === undefined || age >= filter.ageFrom) &&
    (filter.ageTo === undefined || age <= filter.ageTo)
  );
}

// Household ids that have at least one child (isChild below — hoisted, so
// it's callable here despite being declared later in the file) matching the
// given criteria — the pool an "Adults with children in..." filter draws
// its qualifying adults from.
function householdsWithQualifyingChild(all: Profile[], filter: ChildrenFilter): Set<string> {
  const ids = new Set<string>();
  for (const p of all) {
    if (!isChild(p) || !p.household_id) continue;
    if (matchesChildrenFilter(p, filter)) ids.add(p.household_id);
  }
  return ids;
}

export interface ProfileSearchResult {
  profiles: Profile[];
  total: number;
  overallTotal: number;
  page: number;
  pageSize: number;
}

// Exported for direct unit testing (lib/subsplash.filterAndPaginateProfiles.test.ts)
// — it's pure in-memory filtering, no need to go through mock/live data to
// exercise it.
export function filterAndPaginateProfiles(
  all: Profile[],
  {
    search,
    status,
    campus,
    gradeFrom,
    gradeTo,
    ageFrom,
    ageTo,
    sortBy,
    page = 1,
    pageSize = DEFAULT_PAGE_SIZE,
    expandHouseholds,
    withChildren,
    gender,
    maritalStatus,
    birthday,
    teams,
    ministryRoles,
    volunteersOnly,
  }: SearchProfilesParams
): ProfileSearchResult {
  const needle = search?.trim().toLowerCase();
  // Phone numbers are also matched digit-only, so a search like "2159405960"
  // finds a profile displayed/stored as "(215) 940-5960" — formatting
  // shouldn't matter when searching by phone.
  const needleDigits = needle?.replace(/\D/g, "") ?? "";
  const gradeFilterActive = gradeFrom !== undefined || gradeTo !== undefined;
  const lowerGrade = gradeFrom ?? MIN_GRADE_VALUE;
  const upperGrade = gradeTo ?? MAX_GRADE_VALUE;
  const ageFilterActive = ageFrom !== undefined || ageTo !== undefined;
  const qualifyingHouseholdIds = withChildren ? householdsWithQualifyingChild(all, withChildren) : null;

  // Split out from the text-match requirement so expandHouseholds can reuse
  // it: an expanded household member still has to pass status/campus/grade/
  // age, it's only the search-text requirement that's waived for them.
  function matchesNonTextFilters(p: Profile): boolean {
    const matchesStatus = !status?.length || status.includes(p.status);
    // A person can belong to both campuses, so match against every campus
    // they have, not just the first.
    const matchesCampus =
      !campus?.length ||
      (p.campuses ?? (p.campus ? [p.campus] : [])).some((c) => campus.includes(c));
    const matchesTeams = !teams?.length || (p.teams ?? []).some((t) => teams.includes(t));
    const matchesMinistryRoles =
      !ministryRoles?.length || (p.ministry_roles ?? []).some((r) => ministryRoles.includes(r));
    const matchesVolunteersOnly =
      !volunteersOnly || (p.teams?.length ?? 0) > 0 || (p.ministry_roles?.length ?? 0) > 0;
    const matchesGrade =
      !gradeFilterActive ||
      (p.academic_grade_value !== undefined &&
        p.academic_grade_value >= lowerGrade &&
        p.academic_grade_value <= upperGrade);
    const matchesAge =
      !ageFilterActive ||
      (() => {
        const age = p.date_of_birth ? calculateAge(p.date_of_birth) : null;
        if (age === null) return false;
        return (ageFrom === undefined || age >= ageFrom) && (ageTo === undefined || age <= ageTo);
      })();
    // "Adults with children in..." only ever matches adults — the children
    // themselves live in the same qualifying household but aren't the
    // people this filter is asking for.
    const matchesChildren =
      !qualifyingHouseholdIds ||
      (householdMemberType(p.household_role) === "Adult" &&
        !!p.household_id &&
        qualifyingHouseholdIds.has(p.household_id));
    const matchesGender = !gender?.length || (!!p.gender && gender.includes(p.gender.toLowerCase()));
    const matchesMarital =
      !maritalStatus?.length || (!!p.marital_status && maritalStatus.includes(p.marital_status.toLowerCase()));
    const matchesBirthday = !birthday || matchesBirthdayRange(p.date_of_birth, birthday);
    return (
      matchesStatus &&
      matchesCampus &&
      matchesGrade &&
      matchesAge &&
      matchesChildren &&
      matchesGender &&
      matchesMarital &&
      matchesBirthday &&
      matchesTeams &&
      matchesMinistryRoles &&
      matchesVolunteersOnly
    );
  }

  function matchesSearchText(p: Profile): boolean {
    if (!needle) return true;
    return (
      [`${p.first_name ?? ""} ${p.last_name ?? ""}`, p.email ?? ""].some((field) =>
        field.toLowerCase().includes(needle)
      ) ||
      (!!p.phone_number &&
        (p.phone_number.toLowerCase().includes(needle) ||
          (needleDigits.length > 0 && p.phone_number.replace(/\D/g, "").includes(needleDigits))))
    );
  }

  const filtered = all.filter((p) => matchesNonTextFilters(p) && matchesSearchText(p));

  if (expandHouseholds && needle) {
    const matchedHouseholdIds = new Set(
      filtered.map((p) => p.household_id).filter((id): id is string => !!id)
    );
    const alreadyIncluded = new Set(filtered.map((p) => p.id));
    for (const p of all) {
      if (
        p.household_id &&
        matchedHouseholdIds.has(p.household_id) &&
        !alreadyIncluded.has(p.id) &&
        matchesNonTextFilters(p)
      ) {
        filtered.push(p);
        alreadyIncluded.add(p.id);
      }
    }
  }

  // Defaults to last_name to match the order the real-mode walk already
  // fetches in (sort=last_name — see fetchAllProfilesFromSubsplash), so
  // omitting sortBy doesn't change today's behavior. The other name field is
  // a tiebreaker for people who share the primary sort field.
  const primaryKey = sortBy ?? "last_name";
  if (primaryKey === "updated_at" || primaryKey === "created_at") {
    // Newest first — ISO 8601 timestamps compare correctly as plain strings.
    // Name is the tiebreaker for two profiles touched at the same instant.
    filtered.sort(
      (a, b) =>
        (b[primaryKey] ?? "").localeCompare(a[primaryKey] ?? "") ||
        (a.last_name ?? "").localeCompare(b.last_name ?? "") ||
        (a.first_name ?? "").localeCompare(b.first_name ?? "")
    );
  } else {
    const secondaryKey = primaryKey === "last_name" ? "first_name" : "last_name";
    filtered.sort(
      (a, b) =>
        (a[primaryKey] ?? "").localeCompare(b[primaryKey] ?? "") ||
        (a[secondaryKey] ?? "").localeCompare(b[secondaryKey] ?? "")
    );
  }

  const start = (page - 1) * pageSize;
  return {
    profiles: filtered.slice(start, start + pageSize),
    total: filtered.length,
    overallTotal: all.length,
    page,
    pageSize,
  };
}

// "with" = household has at least one member whose household_role is
// "child" (householdMemberType, same Adult/Child split the People page's
// "Adults with Children" filter and the Children directory already use);
// "without" is the "family with no children" case this filter exists for.
export type HouseholdChildrenMode = "with" | "without";

export interface ListHouseholdsParams {
  search?: string;
  campus?: Campus[];
  status?: MemberStatus[];
  gradeFrom?: number;
  gradeTo?: number;
  childrenMode?: HouseholdChildrenMode;
  page?: number;
  pageSize?: number;
}

export interface HouseholdSearchResult {
  households: Household[];
  total: number;
  overallTotal: number;
  page: number;
  pageSize: number;
}

// Exported for direct unit testing (lib/subsplash.filterAndPaginateHouseholds.test.ts),
// same rationale as filterAndPaginateProfiles above.
export function filterAndPaginateHouseholds(
  all: Household[],
  {
    search,
    campus,
    status,
    gradeFrom,
    gradeTo,
    childrenMode,
    page = 1,
    pageSize = DEFAULT_PAGE_SIZE,
  }: ListHouseholdsParams
): HouseholdSearchResult {
  const needle = search?.trim().toLowerCase();
  const gradeFilterActive = gradeFrom !== undefined || gradeTo !== undefined;
  const lowerGrade = gradeFrom ?? MIN_GRADE_VALUE;
  const upperGrade = gradeTo ?? MAX_GRADE_VALUE;

  const filtered = all.filter((h) => {
    const members = h.members ?? [];
    const representativeCampus = householdCampus(h);
    const matchesCampus = !campus?.length || (!!representativeCampus && campus.includes(representativeCampus));
    const matchesSearch =
      !needle ||
      [h.name ?? "", h.address ?? ""].some((field) => field.toLowerCase().includes(needle));
    const matchesStatus = !status?.length || members.some((m) => status.includes(m.status));
    const matchesGrade =
      !gradeFilterActive ||
      members.some(
        (m) =>
          m.academic_grade_value !== undefined &&
          m.academic_grade_value >= lowerGrade &&
          m.academic_grade_value <= upperGrade
      );
    const hasChild = members.some((m) => householdMemberType(m.household_role) === "Child");
    const matchesChildren = !childrenMode || (childrenMode === "with" ? hasChild : !hasChild);
    return matchesCampus && matchesSearch && matchesStatus && matchesGrade && matchesChildren;
  });

  const start = (page - 1) * pageSize;
  return {
    households: filtered.slice(start, start + pageSize),
    total: filtered.length,
    overallTotal: all.length,
    page,
    pageSize,
  };
}

// --- Public API ---

export async function searchProfiles(params: SearchProfilesParams): Promise<ProfileSearchResult> {
  const all = USE_MOCK_DATA ? mockProfiles : await getCachedProfiles();
  return filterAndPaginateProfiles(all, params);
}

// The full profile set (mock fixtures or the cached Subsplash walk). Shared by
// searchChildren and the volunteer-visibility helpers below so they all reason
// over the same data — ADR-0011.
async function allProfiles(): Promise<Profile[]> {
  return USE_MOCK_DATA ? mockProfiles : getCachedProfiles();
}

// The authoritative child marker is household_role === "child" (ADR-0011 /
// ADR-0006), not academic_grade — grades only cover Pre-K–12th and aren't a
// reliable child detector.
function isChild(profile: Profile): boolean {
  return profile.household_role === "child";
}

// Every profile belonging to a child-bearing household — children plus their
// guardians/parents/siblings. This is the pool the Children directory draws
// from and exactly matches profileVisibleToVolunteer's rule below, so
// broadening the list via memberType never exposes anyone a volunteer
// couldn't already reach by opening a child's household (ADR-0011).
async function childFamilyMembers(): Promise<Profile[]> {
  const all = await allProfiles();
  const childBearingHouseholdIds = new Set(
    all.filter(isChild).map((p) => p.household_id).filter((id): id is string => !!id)
  );
  return all.filter((p) => !!p.household_id && childBearingHouseholdIds.has(p.household_id));
}

export type ChildrenMemberType = "Child" | "Adult" | "All";

export interface SearchChildrenParams extends SearchProfilesParams {
  // Which members of child-bearing households to include. Defaults to
  // "Child" so the page's out-of-the-box behavior is unchanged — it only
  // broadens to guardians/parents when a caller explicitly asks.
  memberType?: ChildrenMemberType;
}

function matchesMemberType(profile: Profile, memberType: ChildrenMemberType): boolean {
  if (memberType === "All") return true;
  const type = householdMemberType(profile.household_role);
  return memberType === "Child" ? type === "Child" : type !== "Child";
}

// Children directory (ADR-0011): same filter/paginate/search as
// searchProfiles, but the base set is a child-bearing household's members
// (scoped further by memberType) — so overallTotal reports that scoped
// count, and no unrelated adult can ever appear regardless of the other
// filters.
export async function searchChildren(params: SearchChildrenParams): Promise<ProfileSearchResult> {
  const pool = await childFamilyMembers();
  const memberType = params.memberType ?? "Child";
  const scoped = pool.filter((p) => matchesMemberType(p, memberType));
  return filterAndPaginateProfiles(scoped, params);
}

export interface ParentContact {
  first_name: string;
  last_name: string;
  email: string;
  phone_number?: string;
}

export type ChildWithParents = Profile & {
  parent1?: ParentContact;
  parent2?: ParentContact;
};

// Attaches up to two guardian/parent contacts per child, drawn from the same
// cached profile set the rest of the Children directory reasons over (no new
// Subsplash calls) — used only by the CSV export, which needs a child's own
// row plus their parents' contact info together. This doesn't expose
// anything a volunteer couldn't already see by opening the child's household
// (ADR-0011's profileVisibleToVolunteer already covers a child's parents).
// Parents are picked deterministically (sorted by last, then first name) so
// re-exporting the same filtered set is stable.
export async function attachParentContacts(children: Profile[]): Promise<ChildWithParents[]> {
  const all = await allProfiles();
  const parentsByHousehold = new Map<string, Profile[]>();

  for (const child of children) {
    if (!child.household_id || parentsByHousehold.has(child.household_id)) continue;
    const parents = all
      .filter(
        (p) =>
          p.household_id === child.household_id &&
          (p.household_role === "guardian" || p.household_role === "parent")
      )
      .sort((a, b) => a.last_name.localeCompare(b.last_name) || a.first_name.localeCompare(b.first_name));
    parentsByHousehold.set(child.household_id, parents);
  }

  const toContact = (p: Profile): ParentContact => ({
    first_name: p.first_name,
    last_name: p.last_name,
    email: p.email,
    phone_number: p.phone_number,
  });

  return children.map((child) => {
    const parents = child.household_id ? (parentsByHousehold.get(child.household_id) ?? []) : [];
    return {
      ...child,
      parent1: parents[0] ? toContact(parents[0]) : undefined,
      parent2: parents[1] ? toContact(parents[1]) : undefined,
    };
  });
}

// A household is "child-bearing" if any member is a child. This is the single
// predicate the whole volunteer-scoping model is built on (ADR-0011).
export async function householdHasChild(householdId: string): Promise<boolean> {
  if (!householdId) return false;
  const all = await allProfiles();
  return all.some((p) => p.household_id === householdId && isChild(p));
}

// Volunteer read scope: a profile is visible iff it is a child, or it shares a
// (child-bearing) household with a child — i.e. a child's parents/guardians and
// siblings are visible, but unrelated adults are not. Returns false for an
// unknown id (fail closed — this gates member PII).
export async function profileVisibleToVolunteer(profileId: string): Promise<boolean> {
  const all = await allProfiles();
  const profile = all.find((p) => p.id === profileId);
  if (!profile) return false;
  if (isChild(profile)) return true;
  return (
    !!profile.household_id &&
    all.some((p) => p.household_id === profile.household_id && isChild(p))
  );
}

// Volunteer read scope for a household: visible iff it contains a child.
export function householdVisibleToVolunteer(householdId: string): Promise<boolean> {
  return householdHasChild(householdId);
}

export async function getProfile(id: string): Promise<Profile | null> {
  if (USE_MOCK_DATA) {
    return mockProfiles.find((p) => p.id === id) ?? null;
  }
  try {
    const raw = await subsplashFetch<RawProfile>(
      `/people/v1/profiles/${id}?include=latest-membership-status-change,address`
    );
    return mapProfile(raw);
  } catch {
    return null;
  }
}

function isAccessValueGranted(value: string | undefined): boolean {
  return !!value && ACCESS_GRANTED_VALUES.has(value.trim().toLowerCase());
}

function findAccessField(
  customFields: RawCustomFieldValue[] | undefined
): RawCustomFieldValue | undefined {
  return customFields?.find(
    (f) => f.custom_field_definition.name.trim().toLowerCase() === ACCESS_FIELD_NAME
  );
}

function extractDirectoryAccess(customFields: RawCustomFieldValue[] | undefined): boolean {
  const field = findAccessField(customFields);
  return field ? isAccessValueGranted(extractCustomFieldValue(field)) : false;
}

function findRoleField(customFields: RawCustomFieldValue[] | undefined): RawCustomFieldValue | undefined {
  return customFields?.find(
    (f) => f.custom_field_definition.name.trim().toLowerCase() === ROLE_FIELD_NAME
  );
}

function extractDirectoryRole(customFields: RawCustomFieldValue[] | undefined): DirectoryRole | undefined {
  const field = findRoleField(customFields);
  return field ? normalizeDirectoryRole(extractCustomFieldValue(field)) : undefined;
}

function findNotesField(customFields: RawCustomFieldValue[] | undefined): RawCustomFieldValue | undefined {
  return customFields?.find(
    (f) => f.custom_field_definition.name.trim().toLowerCase() === NOTES_FIELD_NAME
  );
}

function extractCareNotes(customFields: RawCustomFieldValue[] | undefined): string | undefined {
  const field = findNotesField(customFields);
  return field ? extractCustomFieldValue(field) : undefined;
}

// ADR-0027: sign-in resolves a person by verified email alone. Several active
// profiles can share one email (a child using a parent's address, or a test
// profile), and Google display names are too unreliable to disambiguate them
// (nicknames, non-Latin names), so we look at all of them and use the one that
// actually grants access.
export type EmailProfileResolution = {
  id?: string;
  hasAccess: boolean;
  role?: DirectoryRole;
  teams?: string[];
};

const DIRECTORY_ROLE_PRIORITY: DirectoryRole[] = ["Admin", "Team Lead", "Learner", "Volunteer"];

function directoryRoleRank(role: DirectoryRole | undefined): number {
  const i = role ? DIRECTORY_ROLE_PRIORITY.indexOf(role) : -1;
  return i === -1 ? DIRECTORY_ROLE_PRIORITY.length : i;
}

// Pure so it can be tested without Subsplash: picks the profile to sign in as.
// Preference: has DirectoryAccess (highest DirectoryRole among those); else
// highest DirectoryRole; else the first candidate (id only, no access).
export function pickProfileForEmail(
  candidates: { id: string; hasAccess: boolean; role?: DirectoryRole; teams?: string[] }[]
): EmailProfileResolution {
  if (candidates.length === 0) return { hasAccess: false };
  const sorted = [...candidates].sort((a, b) => {
    if (a.hasAccess !== b.hasAccess) return a.hasAccess ? -1 : 1;
    return directoryRoleRank(a.role) - directoryRoleRank(b.role);
  });
  const best = sorted[0];
  // No access and no role on any profile: still return an id for training
  // progress keying, but nothing that grants sign-in.
  return { id: best.id, hasAccess: best.hasAccess, role: best.role, teams: best.teams };
}

// One Subsplash lookup per call. Fails closed (no access, no role, no id) on
// any lookup error, since this decides who can see member PII.
export async function resolveProfileByEmail(email: string): Promise<EmailProfileResolution> {
  try {
    return await lookupProfileByEmail(email);
  } catch {
    return { hasAccess: false };
  }
}

// ADR-0039: every profile, for the User Access page (lib/userAccess.ts).
export function listAllProfiles(): Promise<Profile[]> {
  return allProfiles();
}

// ADR-0039: every active profile on one email, read live (not from the cached
// roster) so an access change sees the fields as they are now. Throws on a
// lookup failure: a caller changing access must not guess.
export async function listProfilesByEmail(email: string): Promise<Profile[]> {
  const needle = email.trim().toLowerCase();
  if (!needle) return [];
  if (USE_MOCK_DATA) return mockProfiles.filter((p) => p.email?.toLowerCase() === needle);
  const data = await subsplashFetch<HalCollection<RawProfile>>(
    `/people/v1/profiles?filter[email]=${encodeURIComponent(needle)}`
  );
  return data._embedded.profiles
    .filter((raw) => !raw.status || raw.status.toLowerCase() === "active")
    .map(mapProfile);
}

// Same lookup, but throws on failure so a caller can tell "no access" from
// "couldn't check" (lib/sessionRefresh.ts).
export async function lookupProfileByEmail(email: string): Promise<EmailProfileResolution> {
  const needle = email.trim().toLowerCase();
  if (!needle) return { hasAccess: false };

  if (USE_MOCK_DATA) {
    return pickProfileForEmail(
      mockProfiles
        .filter((p) => p.email?.toLowerCase() === needle)
        .map((p) => ({
          id: p.id,
          teams: p.teams,
          hasAccess: !!p.custom_fields?.some(
            (f) => f.label.trim().toLowerCase() === ACCESS_FIELD_NAME && isAccessValueGranted(f.value)
          ),
          role: normalizeDirectoryRole(
            p.custom_fields?.find((f) => f.label.trim().toLowerCase() === ROLE_FIELD_NAME)?.value
          ),
        }))
    );
  }

  // filter[email] is exact-match (openapi.yaml: "Wildcards not supported");
  // filter[org_key] is added by subsplashFetch. custom_fields come back on
  // this list response.
  const data = await subsplashFetch<HalCollection<RawProfile>>(
    `/people/v1/profiles?filter[email]=${encodeURIComponent(needle)}`
  );
  return pickProfileForEmail(
    data._embedded.profiles
      .filter((raw) => !raw.status || raw.status.toLowerCase() === "active")
      .map((raw) => ({
        id: raw.id,
        teams: extractTeams(raw.custom_fields),
        hasAccess: extractDirectoryAccess(raw.custom_fields),
        role: extractDirectoryRole(raw.custom_fields),
      }))
  );
}

// ADR-0010: does this email belong to someone granted read-only directory
// access via Subsplash? (Name is no longer part of the match — ADR-0027.)
export async function hasDirectoryAccess(email: string): Promise<boolean> {
  return (await resolveProfileByEmail(email)).hasAccess;
}

// ADR-0017: the DirectoryRole (Admin / Team Lead / Learner / Volunteer) on
// the profile this email resolves to, or undefined if unset or on error.
export async function getDirectoryRole(email: string): Promise<DirectoryRole | undefined> {
  return (await resolveProfileByEmail(email)).role;
}

// ADR-0023: the Subsplash profile id this email resolves to, for the training
// feature. undefined on no match or lookup failure.
export async function getProfileIdByEmail(email: string): Promise<string | undefined> {
  return (await resolveProfileByEmail(email)).id;
}

// Email-code sign-in for learners (ADR-0025): every active profile with this
// email whose DirectoryRole is "Learner" and who has no DirectoryAccess —
// the same rule lib/auth.ts's jwt callback uses to grant the learner role.
// Several can share one email (a child using a parent's address), so this
// returns a list. Fails closed (empty list) on any lookup error.
export async function listLearnerProfilesByEmail(email: string): Promise<{ id: string; name: string }[]> {
  const needle = email.trim().toLowerCase();
  if (!needle) return [];

  if (USE_MOCK_DATA) {
    return mockProfiles
      .filter((p) => {
        if (p.email?.toLowerCase() !== needle) return false;
        const role = normalizeDirectoryRole(
          p.custom_fields?.find((f) => f.label.trim().toLowerCase() === ROLE_FIELD_NAME)?.value
        );
        const access = p.custom_fields?.some(
          (f) => f.label.trim().toLowerCase() === ACCESS_FIELD_NAME && isAccessValueGranted(f.value)
        );
        return role === "Learner" && !access;
      })
      .map((p) => ({ id: p.id, name: `${p.first_name} ${p.last_name}`.trim() }));
  }

  try {
    const data = await subsplashFetch<HalCollection<RawProfile>>(
      `/people/v1/profiles?filter[email]=${encodeURIComponent(needle)}`
    );
    return data._embedded.profiles
      .filter(
        (raw) =>
          (!raw.status || raw.status.toLowerCase() === "active") &&
          extractDirectoryRole(raw.custom_fields) === "Learner" &&
          !extractDirectoryAccess(raw.custom_fields)
      )
      .map((raw) => ({ id: raw.id, name: `${raw.first_name} ${raw.last_name}`.trim() }));
  } catch {
    return [];
  }
}

// Household self-update sign-in: every active profile on this email that is a
// parent/guardian in a household. Children and "other"/"unknown" members are
// deliberately excluded — only a parent or guardian may propose edits for the
// whole household. Fails closed (empty list) on any lookup error.
export interface HouseholdGuardian {
  id: string;
  name: string;
  householdId: string;
  householdName?: string;
}

export function isHouseholdGuardianRole(role: HouseholdRole | undefined): boolean {
  return role === "guardian" || role === "parent";
}

export async function listHouseholdGuardiansByEmail(email: string): Promise<HouseholdGuardian[]> {
  const needle = email.trim().toLowerCase();
  if (!needle) return [];

  if (USE_MOCK_DATA) {
    return mockProfiles
      .filter(
        (p) =>
          p.email?.toLowerCase() === needle &&
          !!p.household_id &&
          isHouseholdGuardianRole(p.household_role) &&
          (!p.status || (p.status as string).toLowerCase() !== "former attender")
      )
      .map((p) => ({
        id: p.id,
        name: `${p.first_name} ${p.last_name}`.trim(),
        householdId: p.household_id as string,
        householdName: p.household_name,
      }));
  }

  try {
    const data = await subsplashFetch<HalCollection<RawProfile>>(
      `/people/v1/profiles?filter[email]=${encodeURIComponent(needle)}`
    );
    return data._embedded.profiles
      .filter(
        (raw) =>
          (!raw.status || raw.status.toLowerCase() === "active") &&
          isHouseholdGuardianRole(raw.household_role) &&
          !!raw._embedded?.household?.id
      )
      .map((raw) => ({
        id: raw.id,
        name: `${raw.first_name} ${raw.last_name}`.trim(),
        householdId: raw._embedded!.household!.id,
        householdName: raw._embedded?.household?.name,
      }));
  } catch {
    return [];
  }
}

// Only the fields actually editable via PATCH /people/v1/profiles/{id} at
// the top level, plus campus and address_parts (handled separately below —
// campus lives in custom_fields, address_parts under _embedded.address, not
// as top-level fields). Membership status (Member/Visitor/etc.) is a
// separate Subsplash resource entirely — see ADR-0007.
export type UpdateProfileInput = Partial<
  Pick<
    Profile,
    | "first_name"
    | "last_name"
    | "email"
    | "phone_number"
    | "gender"
    | "campuses"
    | "directory_access"
    | "directory_role"
    | "teams"
    | "ministry_roles"
    | "allergy_notes"
    | "care_notes"
    | "date_of_birth"
    | "address_parts"
    | "graduation_year"
  >
>;

// Distinguishes "a custom field write couldn't be resolved" (a 422-worthy
// client-ish situation, e.g. an unknown dropdown choice) from an unexpected
// failure, so the API route can respond meaningfully rather than a blanket
// error. Campus keeps its own subclass name for backwards compatibility with
// existing call sites that check `instanceof CampusUpdateError` directly.
export class CustomFieldUpdateError extends Error {}
export class CampusUpdateError extends CustomFieldUpdateError {}

// Subsplash's PATCH body wants phone_number as PhoneNumberWithCountryCode
// ({ significant, country: { calling_code, region_code } }), not the
// formatted display string ("(215) 940-5960") our UI shows and edits —
// confirmed against the live API (a PATCH with the formatted string
// always 400s, regardless of what else is in the body). Only handles
// 10-digit US numbers, matching formatPhone()'s only well-formed output;
// this app's users are all in one US-based church.
function phoneNumberForSubsplash(
  formatted: string
): { significant: string; country: { calling_code: string; region_code: string } } | null {
  const digits = formatted.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length !== 10) {
    throw new Error("Phone number must be a 10-digit US number.");
  }
  return { significant: digits, country: { calling_code: "+1", region_code: "US" } };
}

// Builds the custom_fields entry that sets a profile's campus, discovering
// the field's definition/revision (and dropdown choice id) from real
// profile data — first the profile being edited (freshest revision_id),
// falling back to the cached sample when that profile hasn't set campus
// yet or is missing a choice id we need. Throws CampusUpdateError when the
// write can't be resolved so the caller can report a clear reason.
async function buildCampusFieldInput(
  profileId: string,
  campuses: Campus[]
): Promise<{ custom_field_definition: { id: string; revision_id?: string }; value: object }> {
  const currentRaw = await subsplashFetch<RawProfile>(`/people/v1/profiles/${profileId}`).catch(
    () => null
  );
  const fromProfile = currentRaw ? findCampusField(currentRaw.custom_fields) : undefined;
  let meta = fromProfile ? mergeCampusFieldMeta(null, fromProfile) : null;

  if (!meta || !meta.revisionId || (campusUsesChoices(meta) && campuses.some((c) => !meta!.choiceIds[c]))) {
    const sampled = await getCampusFieldMetaCached();
    if (sampled) {
      meta = meta
        ? { ...sampled, ...meta, choiceIds: { ...sampled.choiceIds, ...meta.choiceIds } }
        : sampled;
    }
  }

  if (!meta || !meta.revisionId) {
    throw new CampusUpdateError(
      "Could not resolve the Campus custom field's write metadata from Subsplash — it may not be configured."
    );
  }

  let value: { choice: { id: string } } | { choices: { id: string }[] } | { text: string };
  if (campusUsesChoices(meta)) {
    const choiceIds: string[] = [];
    for (const campus of campuses) {
      const choiceId = meta.choiceIds[campus];
      if (!choiceId) {
        throw new CampusUpdateError(
          `No known Subsplash dropdown choice id for campus "${campus}" — it hasn't appeared on any sampled profile yet.`
        );
      }
      choiceIds.push(choiceId);
    }
    value = meta.multi
      ? { choices: choiceIds.map((id) => ({ id })) }
      : { choice: { id: choiceIds[0] } };
  } else {
    value = { text: campuses.join(", ") };
  }

  return {
    custom_field_definition: { id: meta.definitionId, revision_id: meta.revisionId },
    value,
  };
}

// Builds the custom_fields entry that grants/revokes DirectoryAccess —
// same discover-from-real-data approach as buildCampusFieldInput, since
// Subsplash has no custom-field-definitions endpoint to look this up
// directly. Lets an admin manage volunteer sign-in access (ADR-0010) from
// this app instead of needing separate access to Subsplash's own UI.
async function buildDirectoryAccessFieldInput(
  profileId: string,
  granted: boolean
): Promise<{ custom_field_definition: { id: string; revision_id?: string }; value: object }> {
  const currentRaw = await subsplashFetch<RawProfile>(`/people/v1/profiles/${profileId}`).catch(
    () => null
  );
  const fromProfile = currentRaw ? findAccessField(currentRaw.custom_fields) : undefined;
  let meta = fromProfile ? mergeAccessFieldMeta(null, fromProfile) : null;
  const targetChoice: "Yes" | "No" = granted ? "Yes" : "No";

  if (!meta || !meta.revisionId || (accessFieldUsesChoices(meta) && !meta.choiceIds[targetChoice])) {
    const sampled = await getAccessFieldMetaCached();
    if (sampled) {
      meta = meta
        ? { ...sampled, ...meta, choiceIds: { ...sampled.choiceIds, ...meta.choiceIds } }
        : sampled;
    }
  }

  if (!meta || !meta.revisionId) {
    throw new CustomFieldUpdateError(
      `Could not resolve the ${ACCESS_FIELD_NAME} custom field's write metadata from Subsplash — it may not be configured.`
    );
  }

  let value: { choice: { id: string } } | { text: string };
  if (accessFieldUsesChoices(meta)) {
    const choiceId = meta.choiceIds[targetChoice];
    if (!choiceId) {
      throw new CustomFieldUpdateError(
        `No known Subsplash dropdown choice id for "${targetChoice}" on the ${ACCESS_FIELD_NAME} field — it hasn't appeared on any sampled profile yet.`
      );
    }
    value = { choice: { id: choiceId } };
  } else {
    value = { text: targetChoice };
  }

  return {
    custom_field_definition: { id: meta.definitionId, revision_id: meta.revisionId },
    value,
  };
}

// Builds the custom_fields entry that sets DirectoryRole — same discover-
// from-real-data approach as buildDirectoryAccessFieldInput, since Subsplash
// has no custom-field-definitions endpoint to look this up directly (ADR-0017).
async function buildDirectoryRoleFieldInput(
  profileId: string,
  role: DirectoryRole
): Promise<{ custom_field_definition: { id: string; revision_id?: string }; value: object }> {
  const currentRaw = await subsplashFetch<RawProfile>(`/people/v1/profiles/${profileId}`).catch(
    () => null
  );
  const fromProfile = currentRaw ? findRoleField(currentRaw.custom_fields) : undefined;
  let meta = fromProfile ? mergeRoleFieldMeta(null, fromProfile) : null;

  if (!meta || !meta.revisionId || (roleFieldUsesChoices(meta) && !meta.choiceIds[role])) {
    const sampled = await getRoleFieldMetaCached();
    if (sampled) {
      meta = meta
        ? { ...sampled, ...meta, choiceIds: { ...sampled.choiceIds, ...meta.choiceIds } }
        : sampled;
    }
  }

  // Page 1 of the roster often has no profile with DirectoryRole set (it's
  // only set on a handful of people), so walk the whole roster and cache
  // what's found (ADR-0023's generic resolver) before giving up — this is
  // what lets "Invite to training" set the new "Learner" choice.
  if (!meta || !meta.revisionId || (roleFieldUsesChoices(meta) && !meta.choiceIds[role])) {
    const resolved = await resolveChoiceFieldMeta(ROLE_FIELD_NAME, [role]);
    if (resolved?.revisionId) {
      const choiceIds: Partial<Record<DirectoryRole, string>> = { ...(meta?.choiceIds ?? {}) };
      for (const [name, id] of Object.entries(resolved.choiceIds)) {
        const normalized = normalizeDirectoryRole(name);
        if (normalized) choiceIds[normalized] = id;
      }
      meta = {
        definitionId: resolved.definitionId,
        revisionId: resolved.revisionId,
        type: resolved.type ?? meta?.type,
        choiceIds,
      };
    }
  }

  if (!meta || !meta.revisionId) {
    throw new CustomFieldUpdateError(
      `Could not find the "DirectoryRole" custom field on any Subsplash profile. In Subsplash, set a DirectoryRole value on one profile (any value), then try again.`
    );
  }

  let value: { choice: { id: string } } | { text: string };
  if (roleFieldUsesChoices(meta)) {
    const choiceId = meta.choiceIds[role];
    if (!choiceId) {
      throw new CustomFieldUpdateError(
        `Subsplash has no "${role}" choice on the DirectoryRole field yet. In Subsplash, add "${role}" to the DirectoryRole dropdown and set it on one profile, then try again.`
      );
    }
    value = { choice: { id: choiceId } };
  } else {
    value = { text: role };
  }

  return {
    custom_field_definition: { id: meta.definitionId, revision_id: meta.revisionId },
    value,
  };
}

// --- Generic choice-field writer (ADR-0023) ---
//
// Every field above (Campus, DirectoryAccess, DirectoryRole, VolunteerNotes)
// has its own hand-written FieldMeta interface/merge/sample/build quartet.
// A training course names an arbitrary Subsplash field
// (trainingCourses.subsplashFieldName), so instead of generating that
// quartet per course, this is one generic path any course can use. Unlike
// the fields above, its resolved meta is persisted in Postgres
// (custom_field_meta_cache) rather than only unstable_cache, so a course's
// write metadata survives once discovered instead of depending on page 1 of
// the live roster still containing a sampled value.
export interface GenericChoiceFieldMeta {
  definitionId: string;
  revisionId?: string;
  type?: string;
  choiceIds: Record<string, string>;
}

function findGenericField(
  customFields: RawCustomFieldValue[] | undefined,
  fieldName: string
): RawCustomFieldValue | undefined {
  const needle = fieldName.trim().toLowerCase();
  return customFields?.find((f) => f.custom_field_definition.name.trim().toLowerCase() === needle);
}

function mergeGenericFieldMeta(
  existing: GenericChoiceFieldMeta | null,
  field: RawCustomFieldValue
): GenericChoiceFieldMeta {
  const def = field.custom_field_definition;
  const meta: GenericChoiceFieldMeta = existing ?? { definitionId: def.id, choiceIds: {} };
  meta.definitionId = def.id;
  if (def.revision_id) meta.revisionId = def.revision_id;
  if (def.type) meta.type = def.type;
  const choices = field.value.choices?.length
    ? field.value.choices
    : field.value.choice
      ? [field.value.choice]
      : [];
  for (const choice of choices) {
    meta.choiceIds[choice.name] = choice.id;
  }
  return meta;
}

function genericFieldUsesChoices(meta: GenericChoiceFieldMeta): boolean {
  return meta.type === "dropdown" || Object.keys(meta.choiceIds).length > 0;
}

// Subsplash DOES expose the org's custom field definitions (with every choice
// and its id) at /people/v1/custom-field-definitions — confirmed against the
// live org. Reading a field's full choice list from here (rather than only
// the choices some profile currently holds) is what lets a never-yet-used
// choice be listed and assigned. Cached briefly: choices rarely change, but a
// newly added choice should appear within about a minute.
interface RawFieldDefinition {
  id: string;
  name: string;
  type?: string;
  revision_id?: string;
  status?: string;
  choices?: { id: string; name: string }[];
}

const getCachedFieldDefinitions = unstable_cache(
  async (): Promise<RawFieldDefinition[]> => {
    const data = await subsplashFetch<HalCollection<RawFieldDefinition>>(
      "/people/v1/custom-field-definitions?page[size]=100"
    );
    return Object.values(data._embedded ?? {})[0] ?? [];
  },
  ["subsplash-field-definitions"],
  { revalidate: 60, tags: ["subsplash-field-defs"] }
);

// The active definition for `fieldName` as write metadata plus its choices in
// Subsplash's own order. Null in mock mode or when the field doesn't exist.
async function getFieldDefinitionMeta(
  fieldName: string
): Promise<(GenericChoiceFieldMeta & { choiceNames: string[] }) | null> {
  if (USE_MOCK_DATA) return null;
  const needle = fieldName.trim().toLowerCase();
  const defs = await getCachedFieldDefinitions();
  const def = defs.find((d) => d.name.trim().toLowerCase() === needle && d.status !== "archived");
  if (!def) return null;
  const choiceIds: Record<string, string> = {};
  for (const c of def.choices ?? []) choiceIds[c.name] = c.id;
  return {
    definitionId: def.id,
    revisionId: def.revision_id,
    type: def.type,
    choiceIds,
    choiceNames: (def.choices ?? []).map((c) => c.name),
  };
}

async function loadCachedFieldMeta(fieldName: string): Promise<GenericChoiceFieldMeta | null> {
  if (!isDbConfigured()) return null;
  const db = getDb();
  const [row] = await db
    .select()
    .from(customFieldMetaCache)
    .where(eq(customFieldMetaCache.fieldName, fieldName))
    .limit(1);
  if (!row) return null;
  return {
    definitionId: row.definitionId,
    revisionId: row.revisionId ?? undefined,
    type: row.type ?? undefined,
    choiceIds: (row.choiceIds as Record<string, string>) ?? {},
  };
}

async function saveCachedFieldMeta(fieldName: string, meta: GenericChoiceFieldMeta): Promise<void> {
  if (!isDbConfigured()) return;
  const db = getDb();
  await db
    .insert(customFieldMetaCache)
    .values({
      fieldName,
      definitionId: meta.definitionId,
      revisionId: meta.revisionId ?? null,
      type: meta.type ?? null,
      choiceIds: meta.choiceIds,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: customFieldMetaCache.fieldName,
      set: {
        definitionId: meta.definitionId,
        revisionId: meta.revisionId ?? null,
        type: meta.type ?? null,
        choiceIds: meta.choiceIds,
        updatedAt: new Date(),
      },
    });
}

// Walks the full roster (bounded by FULL_ROSTER_PAGE_SIZE, same cap every
// other "fetch everything" caller uses) sampling `fieldName`, merging every
// choice seen. Page 1 alone (the sampling every other field here relies on)
// often isn't enough for a brand-new training field — it depends on which
// profiles happen to have a value set yet — so this walks further before
// giving up. Used by the admin "Verify field" action and as a resolve-time
// fallback when neither the DB cache nor the target profile already has a
// usable value.
async function sampleFieldMetaFromRoster(
  fieldName: string,
  wantedChoices: string[] = []
): Promise<GenericChoiceFieldMeta | null> {
  let meta: GenericChoiceFieldMeta | null = null;
  let page = 1;
  while (page <= MAX_SUBSPLASH_PAGES) {
    const data = await subsplashFetch<HalCollection<RawProfile>>(
      `/people/v1/profiles?page[number]=${page}&page[size]=${MAX_SUBSPLASH_PAGE_SIZE}`
    );
    for (const raw of data._embedded.profiles) {
      const field = findGenericField(raw.custom_fields, fieldName);
      if (field) meta = mergeGenericFieldMeta(meta, field);
    }
    // Definition id/revision id are the same across every profile that has
    // the field at all — once we have those plus every choice we're likely
    // to need (checked by the caller), there's no reason to keep walking.
    if (meta?.revisionId && wantedChoices.every((c) => meta!.choiceIds[c])) break;
    if (data._embedded.profiles.length < MAX_SUBSPLASH_PAGE_SIZE) break;
    page += 1;
  }
  return meta;
}

// Resolves `fieldName`'s write metadata: DB cache first, then a roster
// sample (cached back to Postgres so future calls skip the walk). Used by
// both the "Verify field" admin action and buildChoiceFieldInput's
// fallback path.
// A full-roster walk can be 80+ sequential Subsplash requests. When one finds
// nothing usable (the field/choices haven't been set on any profile yet), don't
// repeat it on every learner action — remember the miss for a few minutes.
// Per server instance; the admin "Verify field" button passes force to bypass.
const ROSTER_MISS_TTL_MS = 5 * 60 * 1000;
const rosterMisses = new Map<string, number>();

export async function resolveChoiceFieldMeta(
  fieldName: string,
  wantedChoices: string[] = [],
  opts: { force?: boolean } = {}
): Promise<GenericChoiceFieldMeta | null> {
  const missKey = `${fieldName}|${wantedChoices.join(",")}`;
  const cached = await loadCachedFieldMeta(fieldName);
  // A cached entry only short-circuits when it already knows every choice
  // the caller needs — otherwise a field cached with just one choice would
  // never learn the others.
  if (cached?.revisionId && wantedChoices.every((c) => cached.choiceIds[c])) return cached;
  // Authoritative source first: the field definition lists every choice and
  // id, so no roster walk is needed (and a choice nobody holds yet resolves).
  const fromDefinition = await getFieldDefinitionMeta(fieldName).catch(() => null);
  if (fromDefinition?.revisionId && wantedChoices.every((c) => fromDefinition.choiceIds[c])) {
    const { choiceNames: _choiceNames, ...meta } = fromDefinition;
    void _choiceNames;
    await saveCachedFieldMeta(fieldName, meta);
    return meta;
  }
  const recentMiss = !opts.force && Date.now() - (rosterMisses.get(missKey) ?? 0) < ROSTER_MISS_TTL_MS;
  const sampled = USE_MOCK_DATA || recentMiss ? null : await sampleFieldMetaFromRoster(fieldName, wantedChoices);
  if (!USE_MOCK_DATA && !recentMiss) {
    const complete = !!sampled?.revisionId && wantedChoices.every((c) => sampled.choiceIds[c]);
    if (complete) rosterMisses.delete(missKey);
    else rosterMisses.set(missKey, Date.now());
  }
  const merged = sampled
    ? cached
      ? { ...sampled, choiceIds: { ...sampled.choiceIds, ...cached.choiceIds } }
      : sampled
    : cached;
  if (merged?.revisionId) await saveCachedFieldMeta(fieldName, merged);
  return merged;
}

// Builds the custom_fields entry that sets `fieldName` to `choiceName` on a
// profile — same discover-from-real-data shape as
// buildDirectoryAccessFieldInput/buildDirectoryRoleFieldInput, generalized
// to an arbitrary field name and choice value (ADR-0023). Throws
// CustomFieldUpdateError if the field's write metadata, or the requested
// choice's id, can't be resolved — the caller (lib/training.ts's
// recomputeCourseStatus) catches this and records it as a pending sync
// rather than failing the learner's request.
export async function buildChoiceFieldInput(
  profileId: string,
  fieldName: string,
  choiceName: string,
  opts: { force?: boolean } = {}
): Promise<{ custom_field_definition: { id: string; revision_id?: string }; value: object }> {
  const currentRaw = await subsplashFetch<RawProfile>(`/people/v1/profiles/${profileId}`).catch(
    () => null
  );
  const fromProfile = currentRaw ? findGenericField(currentRaw.custom_fields, fieldName) : undefined;
  let meta = fromProfile ? mergeGenericFieldMeta(null, fromProfile) : null;

  if (!meta || !meta.revisionId || (genericFieldUsesChoices(meta) && !meta.choiceIds[choiceName])) {
    const resolved = await resolveChoiceFieldMeta(fieldName, [choiceName], opts);
    if (resolved) {
      meta = meta
        ? { ...resolved, ...meta, choiceIds: { ...resolved.choiceIds, ...meta.choiceIds } }
        : resolved;
    }
  }

  if (!meta || !meta.revisionId) {
    throw new CustomFieldUpdateError(
      `Could not resolve the "${fieldName}" custom field's write metadata from Subsplash — it may not be configured. Set it once on a test profile, then use "Verify field".`
    );
  }

  let value: { choice: { id: string } } | { text: string };
  if (genericFieldUsesChoices(meta)) {
    const choiceId = meta.choiceIds[choiceName];
    if (!choiceId) {
      throw new CustomFieldUpdateError(
        `No known Subsplash dropdown choice id for "${choiceName}" on the "${fieldName}" field — set it on a test profile once, then use "Verify field".`
      );
    }
    value = { choice: { id: choiceId } };
  } else {
    value = { text: choiceName };
  }

  return {
    custom_field_definition: { id: meta.definitionId, revision_id: meta.revisionId },
    value,
  };
}

// --- Custom field writes: read-modify-write ---
//
// Subsplash treats a PATCH's `custom_fields` array as ALL-OR-NOTHING
// (openapi.yaml → ProfileRequest.custom_fields): whatever is sent replaces
// every custom field on the profile, so sending just one field silently wipes
// all the others (confirmed against the live org). Every write therefore goes
// through mergeCustomFieldInputs, which re-reads the profile's current fields
// and sends them all back with only the intended changes applied.
//
// Subsplash also rejects an empty value ("custom field must have a value"),
// so clearing a field means leaving it out of the list — hence CustomFieldClear.

export interface CustomFieldInput {
  custom_field_definition: { id: string; revision_id?: string };
  value: object;
}
export interface CustomFieldClear {
  custom_field_definition: { id: string };
  clear: true;
}

function rawFieldToInput(f: RawCustomFieldValue): CustomFieldInput | null {
  const v = f.value;
  let value: object;
  if (v.choices?.length) value = { choices: v.choices.map((c) => ({ id: c.id })) };
  else if (v.choice) value = { choice: { id: v.choice.id } };
  else if (v.text) value = { text: v.text };
  else if (v.date) value = { date: v.date };
  else return null; // unset fields can't be sent back (empty values are rejected)
  return {
    custom_field_definition: { id: f.custom_field_definition.id, revision_id: f.custom_field_definition.revision_id },
    value,
  };
}

// The complete custom_fields list to PATCH: the profile's current fields,
// with `changes` applied on top (a change replaces the field with the same
// definition id; a clear removes it). Throws if the profile can't be read —
// better to fail than to send a partial list and wipe the rest.
export async function mergeCustomFieldInputs(
  profileId: string,
  changes: Array<CustomFieldInput | CustomFieldClear>
): Promise<CustomFieldInput[]> {
  const current = await subsplashFetch<RawProfile>(`/people/v1/profiles/${profileId}`);
  const byDefinition = new Map<string, CustomFieldInput>();
  for (const f of current.custom_fields ?? []) {
    const input = rawFieldToInput(f);
    if (input) byDefinition.set(f.custom_field_definition.id, input);
  }
  for (const change of changes) {
    if ("clear" in change) byDefinition.delete(change.custom_field_definition.id);
    else byDefinition.set(change.custom_field_definition.id, change);
  }
  return Array.from(byDefinition.values());
}

// Case-insensitive alphabetical order, shared by every option list.
export function sortAlphabetically(values: Iterable<string>): string[] {
  return Array.from(values).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

// Builds the custom_fields entry for a multi-select (checkbox) choice field
// — Ministry / Ministry Role. An empty `names` array clears the field
// ({choices: []}). Meta comes from the profile's own value first, then the DB
// cache / roster sample, same discovery path as buildChoiceFieldInput.
// Throws CustomFieldUpdateError when the field or a requested choice can't
// be resolved.
export async function buildMultiChoiceFieldInput(
  profileId: string,
  fieldName: string,
  names: string[]
): Promise<CustomFieldInput | CustomFieldClear | null> {
  const currentRaw = await subsplashFetch<RawProfile>(`/people/v1/profiles/${profileId}`).catch(
    () => null
  );
  const fromProfile = currentRaw ? findGenericField(currentRaw.custom_fields, fieldName) : undefined;
  // Subsplash rejects an empty selection, so clearing means omitting the
  // field (see mergeCustomFieldInputs). Nothing to do if it isn't set.
  if (names.length === 0) {
    return fromProfile
      ? { custom_field_definition: { id: fromProfile.custom_field_definition.id }, clear: true }
      : null;
  }
  let meta = fromProfile ? mergeGenericFieldMeta(null, fromProfile) : null;

  if (!meta || !meta.revisionId || names.some((n) => !meta!.choiceIds[n])) {
    const resolved = await resolveChoiceFieldMeta(fieldName, names);
    if (resolved) {
      meta = meta
        ? { ...resolved, ...meta, choiceIds: { ...resolved.choiceIds, ...meta.choiceIds } }
        : resolved;
    }
  }

  if (!meta || !meta.revisionId) {
    throw new CustomFieldUpdateError(
      `Could not resolve the "${fieldName}" custom field's write metadata from Subsplash — it may not be configured, or no profile has a value set yet.`
    );
  }

  const choices: { id: string }[] = [];
  for (const name of names) {
    const id = meta.choiceIds[name];
    if (!id) {
      throw new CustomFieldUpdateError(
        `No known Subsplash choice id for "${name}" on the "${fieldName}" field — set it on a profile once in Subsplash first.`
      );
    }
    choices.push({ id });
  }
  return {
    custom_field_definition: { id: meta.definitionId, revision_id: meta.revisionId },
    value: { choices },
  };
}

// Builds the writes that set a profile's Team across every Ministry field
// (ADR-0032). Each team stays in the field the profile already holds it in,
// otherwise it goes to the first field that offers it as a choice. Fields
// left with no teams are cleared.
export async function buildTeamFieldInputs(
  profileId: string,
  teams: string[]
): Promise<Array<CustomFieldInput | CustomFieldClear>> {
  const currentRaw = await subsplashFetch<RawProfile>(`/people/v1/profiles/${profileId}`).catch(
    () => null
  );
  const fields = await Promise.all(
    MINISTRY_FIELD_NAMES.map(async (name) => {
      const [definition, cached] = await Promise.all([
        getFieldDefinitionMeta(name).catch(() => null),
        loadCachedFieldMeta(name).catch(() => null),
      ]);
      const held = extractChoiceNames(findGenericField(currentRaw?.custom_fields, name));
      // The live definition is authoritative; the cache only stands in for it.
      const offered = definition?.choiceNames ?? Object.keys(cached?.choiceIds ?? {});
      return { name, held, known: new Set([...held, ...offered]), selected: [] as string[] };
    })
  );

  for (const team of teams) {
    const holders = fields.filter((f) => f.held.includes(team));
    let targets = holders.length ? holders : fields.filter((f) => f.known.has(team)).slice(0, 1);
    // Neither the definitions nor the cache know it: fall back to sampling.
    for (const field of targets.length ? [] : fields) {
      const meta = await resolveChoiceFieldMeta(field.name, [team]);
      if (meta?.choiceIds[team]) {
        targets = [field];
        break;
      }
    }
    if (!targets.length) {
      throw new CustomFieldUpdateError(
        `No known Subsplash choice for "${team}" on any Ministry field — set it on a profile once in Subsplash first.`
      );
    }
    targets.forEach((f) => f.selected.push(team));
  }

  const inputs: Array<CustomFieldInput | CustomFieldClear> = [];
  for (const field of fields) {
    const input = await buildMultiChoiceFieldInput(profileId, field.name, field.selected);
    if (input) inputs.push(input);
  }
  return inputs;
}

// Team / Role options for the volunteer roster: every choice defined on the
// Subsplash field (from the custom-field-definitions endpoint), merged with
// anything seen on the roster, sorted alphabetically.
export async function getVolunteerFieldOptions(): Promise<{ teams: string[]; roles: string[] }> {
  const all = await allProfiles();
  const teams = new Set<string>();
  const roles = new Set<string>();
  for (const p of all) {
    p.teams?.forEach((t) => teams.add(t));
    p.ministry_roles?.forEach((r) => roles.add(r));
  }
  if (!USE_MOCK_DATA) {
    // The field definitions list every choice, including ones no profile
    // holds yet; the write-meta cache is a fallback if that call fails.
    const addChoices = async (fieldName: string, into: Set<string>) => {
      const def = await getFieldDefinitionMeta(fieldName).catch(() => null);
      const names =
        def?.choiceNames ??
        Object.keys((await loadCachedFieldMeta(fieldName).catch(() => null))?.choiceIds ?? {});
      names.forEach((n) => into.add(n));
    };
    await Promise.all([
      ...MINISTRY_FIELD_NAMES.map((n) => addChoices(n, teams)),
      addChoices(MINISTRY_ROLE_FIELD_NAME, roles),
    ]);
  }
  return { teams: sortAlphabetically(teams), roles: sortAlphabetically(roles) };
}

// Sets an arbitrary Subsplash choice field to `choiceName` on a profile —
// the training-course equivalent of updateProfile's campus/directory_access/
// directory_role/care_notes writes, but generic since the field name is
// data (trainingCourses.subsplashFieldName), not a fixed constant. Mock mode
// edits mockProfiles in place, matching updateProfile's own mock branch.
export async function setChoiceCustomField(
  profileId: string,
  fieldName: string,
  choiceName: string,
  opts: { force?: boolean } = {}
): Promise<void> {
  if (USE_MOCK_DATA) {
    const existing = mockProfiles.find((p) => p.id === profileId);
    if (!existing) throw new Error(`Profile not found: ${profileId}`);
    const needle = fieldName.trim().toLowerCase();
    const field = existing.custom_fields?.find((f) => f.label.trim().toLowerCase() === needle);
    if (field) {
      field.value = choiceName;
    } else {
      existing.custom_fields = [
        ...(existing.custom_fields ?? []),
        { id: `cf-${needle}`, label: fieldName, value: choiceName },
      ];
    }
    return;
  }

  if (!ORG_KEY) {
    throw new Error("Missing SUBSPLASH_ORG_KEY — required as filter[org_key] on every request.");
  }
  const input = await buildChoiceFieldInput(profileId, fieldName, choiceName, opts);
  const token = await getServiceToken();
  const res = await fetch(`${BASE_URL}/people/v1/profiles/${profileId}?filter[org_key]=${ORG_KEY}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ custom_fields: await mergeCustomFieldInputs(profileId, [input]) }),
  });
  if (!res.ok) {
    throw new Error(`Subsplash API error: ${res.status} PATCH /people/v1/profiles/${profileId}`);
  }
  revalidateTag("subsplash-profiles");
}

// `revalidate: false` skips evicting the cached roster. The household
// self-update portal uses it: a family saving its own details shouldn't make
// every later read re-walk the whole org (other staff see the change within
// CACHE_REVALIDATE_SECONDS instead).
export interface WriteOptions {
  revalidate?: boolean;
}

// Mock-mode write for a multi-select field's generic custom_fields entry; the
// caller sets the typed array (teams / ministry_roles).
function setMockChoiceList(
  profile: Profile,
  label: string,
  fieldName: string,
  fallbackId: string,
  values: string[]
): void {
  const joined = values.join(", ");
  const field = profile.custom_fields?.find((f) => f.label.trim().toLowerCase() === fieldName);
  if (field) {
    field.value = joined;
  } else {
    profile.custom_fields = [...(profile.custom_fields ?? []), { id: fallbackId, label, value: joined }];
  }
}

export async function updateProfile(id: string, patch: UpdateProfileInput, opts: WriteOptions = {}): Promise<Profile> {
  const {
    campuses,
    directory_access,
    directory_role,
    teams,
    ministry_roles,
    care_notes,
    address_parts,
    date_of_birth,
    ...topLevelPatch
  } = patch;

  if (USE_MOCK_DATA) {
    const existing = mockProfiles.find((p) => p.id === id);
    if (!existing) throw new Error(`Profile not found: ${id}`);
    Object.assign(existing, topLevelPatch, { updated_at: new Date().toISOString() });
    if (date_of_birth !== undefined) {
      existing.date_of_birth = date_of_birth || undefined;
    }
    if (topLevelPatch.graduation_year !== undefined) {
      // Subsplash computes the grade from the graduation year; mirror that.
      const value = gradeValueForGraduationYear(topLevelPatch.graduation_year);
      existing.academic_grade_value = value;
      existing.academic_grade = gradeLabelForValue(value);
    }
    if (campuses !== undefined) {
      const campus = campuses.join(", ");
      existing.campus = campuses[0];
      existing.campuses = campuses;
      const campusField = existing.custom_fields?.find((f) => f.label.toLowerCase() === "campus");
      if (campusField) {
        campusField.value = campus;
      } else {
        existing.custom_fields = [
          ...(existing.custom_fields ?? []),
          { id: "cf-campus", label: "Campus", value: campus },
        ];
      }
    }
    if (directory_access !== undefined) {
      existing.directory_access = directory_access;
      const accessValue = directory_access ? "Yes" : "No";
      const accessField = existing.custom_fields?.find(
        (f) => f.label.trim().toLowerCase() === ACCESS_FIELD_NAME
      );
      if (accessField) {
        accessField.value = accessValue;
      } else {
        existing.custom_fields = [
          ...(existing.custom_fields ?? []),
          { id: "cf-access", label: "DirectoryAccess", value: accessValue },
        ];
      }
    }
    if (directory_role !== undefined) {
      existing.directory_role = directory_role;
      const roleField = existing.custom_fields?.find(
        (f) => f.label.trim().toLowerCase() === ROLE_FIELD_NAME
      );
      if (roleField) {
        roleField.value = directory_role;
      } else {
        existing.custom_fields = [
          ...(existing.custom_fields ?? []),
          { id: "cf-role", label: "DirectoryRole", value: directory_role },
        ];
      }
    }
    if (teams !== undefined) {
      existing.teams = teams;
      setMockChoiceList(existing, "Ministry", "ministry", "cf-ministry", teams);
    }
    if (ministry_roles !== undefined) {
      existing.ministry_roles = ministry_roles;
      setMockChoiceList(existing, "Ministry Role", MINISTRY_ROLE_FIELD_NAME, "cf-ministry-role", ministry_roles);
    }
    if (care_notes !== undefined) {
      existing.care_notes = care_notes;
      const notesField = existing.custom_fields?.find(
        (f) => f.label.trim().toLowerCase() === NOTES_FIELD_NAME
      );
      if (notesField) {
        notesField.value = care_notes;
      } else {
        existing.custom_fields = [
          ...(existing.custom_fields ?? []),
          { id: "cf-notes", label: "VOLUNTEERNOTES", value: care_notes },
        ];
      }
    }
    if (address_parts !== undefined) {
      const mergedParts: HouseholdAddress = { ...(existing.address_parts ?? {}), ...address_parts };
      existing.address_parts = mergedParts;
      existing.address = formatAddressParts(mergedParts);
    }
    return existing;
  }

  if (!ORG_KEY) {
    throw new Error("Missing SUBSPLASH_ORG_KEY — required as filter[org_key] on every request.");
  }

  // Care notes are Subsplash's built-in child "care_notes" profile field
  // (ADR-0030), a plain top-level string like allergy_notes.
  const body: Record<string, unknown> = { ...topLevelPatch };
  if (care_notes !== undefined) body.care_notes = care_notes;
  if (topLevelPatch.phone_number !== undefined) {
    body.phone_number = phoneNumberForSubsplash(topLevelPatch.phone_number);
  }
  // Cleared optional fields are sent as null, not "".
  if (topLevelPatch.gender === "") body.gender = null;
  if (topLevelPatch.email === "") body.email = null;
  if (date_of_birth !== undefined) {
    // Subsplash's date_of_birth is a nullable date field — an empty string
    // isn't a valid date, so clearing the field means sending null.
    body.date_of_birth = date_of_birth || null;
  }
  // Campus, DirectoryAccess, DirectoryRole, and VolunteerNotes all live in
  // custom fields, not top-level columns, so they ride along in the same
  // PATCH via the custom_fields array (openapi.yaml → CustomFieldValueInput).
  const customFieldInputs: Array<CustomFieldInput | CustomFieldClear> = [];
  if (campuses !== undefined) {
    customFieldInputs.push(await buildCampusFieldInput(id, campuses));
  }
  if (directory_access !== undefined) {
    customFieldInputs.push(await buildDirectoryAccessFieldInput(id, directory_access));
  }
  if (directory_role !== undefined) {
    customFieldInputs.push(await buildDirectoryRoleFieldInput(id, directory_role));
  }
  if (teams !== undefined) {
    customFieldInputs.push(...(await buildTeamFieldInputs(id, teams)));
  }
  if (ministry_roles !== undefined) {
    const input = await buildMultiChoiceFieldInput(id, MINISTRY_ROLE_FIELD_NAME, ministry_roles);
    if (input) customFieldInputs.push(input);
  }
  if (customFieldInputs.length > 0) {
    body.custom_fields = await mergeCustomFieldInputs(id, customFieldInputs);
  }
  // A profile's own address (independent of the household's) lives under
  // _embedded.address, same shape as the household write (openapi.yaml →
  // ProfileRequest._embedded.address).
  if (address_parts !== undefined) {
    // Subsplash creates the address when the profile has none yet, and
    // refuses it without an org_key ("either an org_key or app_key is
    // required").
    body._embedded = { address: { ...address_parts, org_key: ORG_KEY } };
  }

  const token = await getServiceToken();
  const res = await fetch(`${BASE_URL}/people/v1/profiles/${id}?filter[org_key]=${ORG_KEY}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`Subsplash API error: ${res.status} PATCH /people/v1/profiles/${id}${await apiErrorDetail(res)}`);
  }
  // Otherwise the People list would show stale data for up to
  // CACHE_REVALIDATE_SECONDS after a save (ADR-0009).
  if (opts.revalidate !== false) revalidateTag("subsplash-profiles");
  return mapProfile((await res.json()) as RawProfile);
}

// Adds a person to an existing household. Used only by the household
// self-update review (lib/householdUpdates.ts) after an admin accepts a
// proposed new member. Subsplash requires household_role and
// _embedded.household.id when a profile joins a household, and finds or
// creates the underlying end user from the properties we send (openapi.yaml,
// POST /people/v1/profiles). Subsplash rejects duplicates per end user, so the
// admin screen checks for likely duplicates before this is called.
export interface CreateProfileInput {
  first_name: string;
  last_name: string;
  household_id: string;
  household_role: "guardian" | "parent" | "child";
  date_of_birth?: string;
  graduation_year?: number;
  gender?: string;
  // Deliberately no email: Subsplash matches the end user by email first, so a
  // child using a parent's address matched the parent and got 409 "duplicate
  // profile for user and org". The email is set with a follow-up update.
}

export async function createProfile(input: CreateProfileInput): Promise<Profile> {
  if (USE_MOCK_DATA) {
    const nowIso = new Date().toISOString();
    const household = mockHouseholds.find((h) => h.id === input.household_id);
    if (!household) throw new Error(`Household not found: ${input.household_id}`);
    const gradeValue =
      input.graduation_year !== undefined ? gradeValueForGraduationYear(input.graduation_year) : undefined;
    const created: Profile = {
      id: `profile-${crypto.randomUUID()}`,
      first_name: input.first_name,
      last_name: input.last_name,
      email: "",
      date_of_birth: input.date_of_birth,
      gender: input.gender,
      household_id: household.id,
      household_name: household.name,
      household_role: input.household_role,
      graduation_year: input.graduation_year,
      academic_grade_value: gradeValue,
      academic_grade: gradeLabelForValue(gradeValue),
      status: "Visitor",
      created_at: nowIso,
      updated_at: nowIso,
    };
    mockProfiles.push(created);
    return created;
  }

  if (!ORG_KEY) {
    throw new Error("Missing SUBSPLASH_ORG_KEY — required as filter[org_key] on every request.");
  }
  const body: Record<string, unknown> = {
    // Subsplash reads the org from the JSON body on create (the filter[org_key]
    // query param is ignored for POST); without it the call 403s with
    // "lacks sufficient permissions" even for a valid token.
    org_key: ORG_KEY,
    first_name: input.first_name,
    last_name: input.last_name,
    household_role: input.household_role,
    _embedded: {
      // No id: Subsplash finds or creates the end user from these properties.
      // An empty object is treated as missing ("400 missing end-user"), so the
      // name always goes in. No email here (see CreateProfileInput).
      "end-user": {
        first_name: input.first_name,
        last_name: input.last_name,
      },
      household: { id: input.household_id },
    },
  };
  if (input.date_of_birth) body.date_of_birth = input.date_of_birth;
  if (input.graduation_year !== undefined) body.graduation_year = input.graduation_year;
  if (input.gender) body.gender = input.gender;

  const token = await getServiceToken();
  const res = await fetch(`${BASE_URL}/people/v1/profiles?filter[org_key]=${ORG_KEY}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await apiErrorDetail(res);
    if (res.status === 403) {
      throw new Error(
        `Subsplash refused to create the profile${detail}. The API credential needs permission to create profiles; until then, add this person in Subsplash directly.`
      );
    }
    throw new Error(`Subsplash API error: ${res.status} POST /people/v1/profiles${detail}`);
  }
  revalidateTag("subsplash-profiles");
  revalidateTag("subsplash-households");
  return mapProfile((await res.json()) as RawProfile);
}

export async function listHouseholds(params: ListHouseholdsParams): Promise<HouseholdSearchResult> {
  // Household cards need member previews/counts and a derived campus
  // (lib/household.ts), so members are joined in here even though this is
  // the "list" fetch. Real mode joins from the (separately cached)
  // profiles walk rather than requesting include=members on the household
  // walk itself — see getCachedHouseholds for why.
  const all = USE_MOCK_DATA
    ? mockHouseholds.map((h) => ({
        ...h,
        address_parts: h.address_parts ?? parseAddressString(h.address),
        members: mockProfiles.filter((p) => p.household_id === h.id),
      }))
    : await (async () => {
        const [households, profiles] = await Promise.all([getCachedHouseholds(), getCachedProfiles()]);
        return households.map((h) => ({
          ...h,
          members: profiles.filter((p) => p.household_id === h.id),
        }));
      })();
  return filterAndPaginateHouseholds(all, params);
}

export async function getHousehold(id: string): Promise<Household | null> {
  if (USE_MOCK_DATA) {
    const household = mockHouseholds.find((h) => h.id === id);
    if (!household) return null;
    return {
      ...household,
      address_parts: household.address_parts ?? parseAddressString(household.address),
      members: mockProfiles.filter((p) => p.household_id === id),
    };
  }
  try {
    const raw = await subsplashFetch<RawHousehold>(`/people/v1/households/${id}?include=members,address`);
    const household = mapHousehold(raw);
    if (household.members?.length) {
      // include=members never embeds a member's latest-membership-status-
      // change (confirmed against the live API, including nested include
      // attempts), so every member showed as "Visitor" via mapProfile's
      // fallback. The (separately cached) profiles walk already has the
      // correct status for each — swap in that copy where available.
      const cachedProfiles = await getCachedProfiles();
      const byId = new Map(cachedProfiles.map((p) => [p.id, p]));
      household.members = household.members.map((m) => byId.get(m.id) ?? m);
    }
    return household;
  } catch {
    return null;
  }
}

// The household as Subsplash has it right now, for the self-update portal.
// getHousehold() joins members from the full cached roster walk (only to get
// membership status), which is a cold 15-40s walk after any write. Here each
// member is read directly instead: a household is a handful of people, fetched
// in parallel, and the data is live rather than up to 5 minutes old.
export async function getHouseholdLive(id: string): Promise<Household | null> {
  if (USE_MOCK_DATA) return getHousehold(id);
  try {
    const raw = await subsplashFetch<RawHousehold>(`/people/v1/households/${id}?include=members,address`);
    const household = mapHousehold(raw);
    if (household.members?.length) {
      household.members = await Promise.all(household.members.map(async (m) => (await getProfile(m.id)) ?? m));
    }
    return household;
  } catch {
    return null;
  }
}

export type UpdateHouseholdInput = Partial<HouseholdAddress>;

export async function updateHousehold(id: string, patch: UpdateHouseholdInput, opts: WriteOptions = {}): Promise<Household> {
  if (USE_MOCK_DATA) {
    const existing = mockHouseholds.find((h) => h.id === id);
    if (!existing) throw new Error(`Household not found: ${id}`);
    const mergedParts: HouseholdAddress = {
      ...(existing.address_parts ?? parseAddressString(existing.address) ?? {}),
      ...patch,
    };
    existing.address_parts = mergedParts;
    existing.address = formatAddressParts(mergedParts);
    existing.updated_at = new Date().toISOString();
    return existing;
  }

  if (!ORG_KEY) {
    throw new Error("Missing SUBSPLASH_ORG_KEY — required as filter[org_key] on every request.");
  }
  const token = await getServiceToken();
  const res = await fetch(`${BASE_URL}/people/v1/households/${id}?filter[org_key]=${ORG_KEY}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    // Subsplash wants a structured _embedded.address (street/city/state/
    // postal_code) — confirmed in openapi.yaml's Address schema. We carry
    // those parts through the whole edit flow, so send them directly.
    body: JSON.stringify(Object.keys(patch).length > 0 ? { _embedded: { address: patch } } : {}),
  });
  if (!res.ok) {
    throw new Error(`Subsplash API error: ${res.status} PATCH /people/v1/households/${id}${await apiErrorDetail(res)}`);
  }
  if (opts.revalidate !== false) revalidateTag("subsplash-households");
  return mapHousehold((await res.json()) as RawHousehold);
}
