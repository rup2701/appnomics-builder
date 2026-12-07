import { packParam } from "@/lib/builder/site-brief";

/**
 * The idea, kind and pack a person arrived with travel through sign-in and sign-up, so the project starts from them afterwards.
 * Shared by /signin and /signup.
 */
export type Arrival = { idea?: string; kind?: string; pack?: string };

/** The query string that carries an arrival, or "" when there is nothing to carry. */
export function arrivalParams(a: Arrival): string {
  const idea = a.idea?.trim().slice(0, 1000);
  const site = a.kind === "site";
  const pack = site ? packParam(a.pack) : undefined;
  return new URLSearchParams({ ...(idea ? { idea } : {}), ...(site ? { kind: "site" } : {}), ...(pack ? { pack } : {}) }).toString();
}

/** Where to go once signed in: the new project for an idea, else home. */
export function afterSignIn(a: Arrival): string {
  const q = arrivalParams(a);
  return q ? `/new?${q}` : "/";
}

/** A page with the arrival kept and, when given, an error code. */
export function withArrival(path: "/signin" | "/signup", a: Arrival, error?: string): string {
  const q = new URLSearchParams(arrivalParams(a));
  if (error) q.set("error", error);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}
