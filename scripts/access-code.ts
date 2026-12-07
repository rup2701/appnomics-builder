/**
 * Manage beta access codes. Run from the builder folder (it reads DATABASE_URL from .env):
 *   npm run code -- create --label philippe [--uses 1] [--builds 2] [--days 14] [--access 90] [--projects 1]
 * --days is how long the code can be used to join. --access is how many days each person's access lasts from the day they join,
 * and --projects caps the projects their team may start (a 3-month free trial with one site: --access 90 --projects 1).
 *   npm run code -- list
 *   npm run code -- revoke --label philippe      (or --hint AB12, the last four characters)
 * `create` prints the code once. Only its hash is stored, so a lost code cannot be read back: revoke it and make another.
 */
import { and, desc, eq, isNull } from "drizzle-orm";
import { db, pool, schema } from "../src/db";
import { generateCode, hashCode } from "../src/lib/access-code";
import { offerText } from "../src/lib/access-terms";

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const num = (name: string) => {
  const v = opt(name);
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) throw new Error(`--${name} must be a whole number`);
  return n;
};

async function main() {
  if (cmd === "create") {
    const label = opt("label");
    if (!label) throw new Error("create needs --label (who the code is for)");
    const maxUses = num("uses") ?? 1;
    const buildLimit = num("builds");
    const days = num("days");
    const accessDays = num("access");
    const projectLimit = num("projects");
    const code = generateCode(label);
    await db.insert(schema.accessCodes).values({
      codeHash: hashCode(code),
      hint: code.slice(-4),
      label,
      maxUses,
      buildLimit: buildLimit ?? null,
      accessDays: accessDays || null,
      projectLimit: projectLimit || null,
      expiresAt: days ? new Date(Date.now() + days * 86_400_000) : null,
    });
    console.log(`\nAccess code for ${label}:\n\n  ${code}\n`);
    console.log(`Uses: ${maxUses}${buildLimit !== undefined ? `, site builds each: ${buildLimit}` : ", site builds: the global limit"}${days ? `, expires in ${days} days` : ""}.`);
    const offer = offerText({ accessDays: accessDays || null, projectLimit: projectLimit || null });
    if (offer) console.log(`Each person gets ${offer}.`);
    const base = (process.env.APP_URL || "https://builder.appnomics.dev").replace(/\/$/, "");
    console.log(`\nInvite link (opens Create your account with the code filled in):\n\n  ${base}/signup?code=${code}\n`);
    console.log("It is shown only now. Send the link, or the code to type on Create your account.");
  } else if (cmd === "list") {
    const rows = await db.select().from(schema.accessCodes).orderBy(desc(schema.accessCodes.createdAt));
    if (!rows.length) console.log("No access codes yet.");
    for (const r of rows) {
      const state = r.revokedAt ? "REVOKED" : r.expiresAt && r.expiresAt <= new Date() ? "expired" : r.uses >= r.maxUses ? "used up" : "open";
      console.log(`${r.label.padEnd(16)} ...${r.hint}  ${state.padEnd(8)} uses ${r.uses}/${r.maxUses}  builds ${r.buildLimit ?? "global"}  ${offerText(r) ?? "no limits"}  ${r.createdAt.toISOString().slice(0, 10)}`);
    }
  } else if (cmd === "revoke") {
    const label = opt("label");
    const hint = opt("hint");
    if (!label && !hint) throw new Error("revoke needs --label or --hint");
    const where = and(label ? eq(schema.accessCodes.label, label) : undefined, hint ? eq(schema.accessCodes.hint, hint.toUpperCase()) : undefined, isNull(schema.accessCodes.revokedAt));
    const done = await db.update(schema.accessCodes).set({ revokedAt: new Date() }).where(where).returning({ label: schema.accessCodes.label, hint: schema.accessCodes.hint });
    console.log(done.length ? `Revoked: ${done.map((d) => `${d.label} ...${d.hint}`).join(", ")}. People who joined with it can no longer use the builder.` : "No open code matched.");
  } else {
    console.log("Usage: npm run code -- create --label NAME [--uses 1] [--builds 2] [--days 14] [--access 90] [--projects 1] | list | revoke --label NAME");
  }
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
