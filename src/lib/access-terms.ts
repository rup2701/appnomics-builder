/**
 * What an access code gives, in plain words, and when the access it gives ends. No database here, so it is easy to test.
 * The code itself is checked and redeemed in access-code.ts.
 */

export type CodeTerms = { accessDays: number | null; projectLimit: number | null };

const DAY = 86_400_000;

/** When access ends for someone joining now with a code of this many days. Null means it never ends. */
export function accessUntilFrom(days: number | null | undefined, now = new Date()): Date | null {
  return days && days > 0 ? new Date(now.getTime() + days * DAY) : null;
}

/** Whether access that ends at this time has ended. Null never ends. */
export function hasEnded(until: Date | null | undefined, now = new Date()): boolean {
  return Boolean(until && until <= now);
}

/** 90 is "3 months", 365 is "1 year", 14 is "14 days". */
export function lengthText(days: number): string {
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  if (days % 365 === 0) return plural(days / 365, "year");
  if (days % 30 === 0) return plural(days / 30, "month");
  return plural(days, "day");
}

/** "3 months free and 1 project", or null when the code sets neither. Shown on the sign-up page under a good code. */
export function offerText(t: CodeTerms): string | null {
  const parts = [t.accessDays ? `${lengthText(t.accessDays)} free` : null, t.projectLimit ? `${t.projectLimit} ${t.projectLimit === 1 ? "project" : "projects"}` : null].filter(Boolean);
  return parts.length ? parts.join(" and ") : null;
}

/** Whether a team on this cap may start another project. Null or 0 means no cap. Archived projects count, so archiving does not free a place. */
export function mayCreateProject(limit: number | null | undefined, made: number): boolean {
  return !limit || made < limit;
}
