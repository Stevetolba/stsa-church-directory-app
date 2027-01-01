// One address each, ignoring case.
export function uniqueEmails(emails: (string | undefined)[]): string[] {
  const byKey = new Map<string, string>();
  for (const email of emails) {
    const key = email?.trim().toLowerCase();
    if (key && !byKey.has(key)) byKey.set(key, email!.trim());
  }
  return Array.from(byKey.values());
}
