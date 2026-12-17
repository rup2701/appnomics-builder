"use server";

import { eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { getUser } from "@/lib/session";
import { isAdmin } from "@/lib/admin";
import { foundersDb, foundersSchema } from "@/db/founders";
import { PIPELINE_STAGES } from "@/lib/founders/week";
import { db as builderDb, schema } from "@/db";
import { freeChange } from "@/lib/builder/publish-failures";
import type { WorkspaceState } from "@/lib/workspace/types";

/** Pipeline edits on /founders. Admins only (ADMIN_EMAILS); checked on every post. */
async function guard() {
  const user = await getUser();
  if (!user) redirect("/signin");
  if (!isAdmin(user)) notFound();
}

const text = (f: FormData, k: string, max = 500) => String(f.get(k) ?? "").trim().slice(0, max);
const date = (f: FormData, k: string) => {
  const s = text(f, k, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
};
const stage = (f: FormData) => {
  const s = text(f, "stage", 40);
  return (PIPELINE_STAGES as readonly string[]).includes(s) ? s : "Approached";
};
const row = (f: FormData) => ({
  name: text(f, "name", 120),
  org: text(f, "org", 120),
  via: text(f, "via", 120),
  stage: stage(f),
  lastContact: date(f, "lastContact"),
  nextStep: text(f, "nextStep"),
  nextDate: date(f, "nextDate"),
  notes: text(f, "notes", 2000),
});
const back = (f: FormData) => {
  const week = text(f, "week", 10);
  redirect(/^\d{4}-\d{2}-\d{2}$/.test(week) ? `/founders?week=${week}#pipeline` : "/founders#pipeline");
};

export async function savePipelineAction(f: FormData) {
  await guard();
  const id = text(f, "id", 36);
  const values = row(f);
  if (!values.name) back(f);
  const db = foundersDb();
  if (/^[0-9a-f-]{36}$/i.test(id)) {
    await db.update(foundersSchema.pipeline).set({ ...values, updatedAt: new Date() }).where(eq(foundersSchema.pipeline.id, id));
  } else {
    await db.insert(foundersSchema.pipeline).values(values);
  }
  back(f);
}

export async function deletePipelineAction(f: FormData) {
  await guard();
  const id = text(f, "id", 36);
  if (/^[0-9a-f-]{36}$/i.test(id)) await foundersDb().delete(foundersSchema.pipeline).where(eq(foundersSchema.pipeline.id, id));
  back(f);
}

/** After we fix what stopped an owner's change: the card offers publishing again. Emailing the owner stays with RP. */
export async function freeChangeAction(f: FormData) {
  await guard();
  const id = text(f, "projectId", 36);
  const msgId = Number(text(f, "msgId", 12));
  if (/^[0-9a-f-]{36}$/i.test(id) && Number.isInteger(msgId)) {
    await builderDb.transaction(async (tx) => {
      const [row] = await tx.select({ state: schema.projects.state }).from(schema.projects).where(eq(schema.projects.id, id)).for("update");
      if (row) await tx.update(schema.projects).set({ state: freeChange(row.state as WorkspaceState, msgId), updatedAt: new Date() }).where(eq(schema.projects.id, id));
    });
  }
  redirect("/founders");
}
