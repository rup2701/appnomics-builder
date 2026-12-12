import { NextResponse } from "next/server";
import { and, count, eq, gte } from "drizzle-orm";
import { foundersConfigured, foundersDb, foundersSchema } from "@/db/founders";
import { sendEmail } from "@/lib/notify";
import { RESPONSE_ORIGINS, handleResponse, type Answer, type ResponseDeps } from "@/lib/founders/responses";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** appnomics.dev, plus the landing site on this machine while developing. */
const origins = process.env.NODE_ENV === "production" ? RESPONSE_ORIGINS : [...RESPONSE_ORIGINS, "http://localhost:3000", "http://localhost:3001"];

function cors(origin: string) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

const deps = (): ResponseDeps => {
  const t = foundersSchema.responses;
  return {
    configured: foundersConfigured(),
    origins,
    salt: process.env.RESERVE_HASH_SALT || process.env.SESSION_SECRET || "responses",
    notify: process.env.ADMIN_NOTIFY_EMAIL?.trim() || undefined,
    now: () => new Date(),
    async recent(ipHash, since) {
      const db = foundersDb();
      const [a] = await db.select({ n: count() }).from(t).where(gte(t.createdAt, since));
      const [v] = await db.select({ n: count() }).from(t).where(and(eq(t.ipHash, ipHash), gte(t.createdAt, since)));
      return { all: a?.n ?? 0, visitor: v?.n ?? 0 };
    },
    async save(r) {
      const [row] = await foundersDb().insert(t).values({ page: r.page, name: r.name, email: r.email, answers: r.answers satisfies Answer[], ipHash: r.ipHash }).returning({ id: t.id });
      return row.id;
    },
    async mail(to, msg) {
      const r = await sendEmail(process.env, to, msg);
      if (!r.ok) console.error("response email not sent:", r.error);
      return r.ok;
    },
    async markEmailed(id) {
      await foundersDb().update(t).set({ emailed: true }).where(eq(t.id, id));
    },
  };
};

/** A page at appnomics.dev/for/<page> posts its answers here. See src/lib/founders/responses.ts for the rules. */
export async function POST(req: Request) {
  const input = await req.json().catch(() => null);
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const r = await handleResponse(input, { origin: req.headers.get("origin"), ip }, deps());
  return NextResponse.json(r.body, { status: r.status, headers: r.origin ? cors(r.origin) : undefined });
}

/** The browser asks first (a preflight). It is answered only for appnomics.dev. */
export async function OPTIONS(req: Request) {
  const origin = req.headers.get("origin");
  const ok = !!origin && origins.includes(origin);
  return new NextResponse(null, { status: ok ? 204 : 403, headers: ok ? cors(origin) : undefined });
}
