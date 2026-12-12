import { boolean, date, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/**
 * The founders database (APP-57): its own Neon database at FOUNDERS_DATABASE_URL, apart from customer data.
 * Migrations: drizzle.founders.config.ts writes them to ./drizzle-founders; `npm run founders:migrate` applies them.
 */

/** One row a week, written by scripts/founders-week.mts on Fridays. `sections` is a FoundersWeek (src/lib/founders/week.ts). */
export const weeks = pgTable("weeks", {
  id: uuid("id").primaryKey().defaultRandom(),
  /** The Friday the week ends on. One row a week; writing the same week again replaces it. */
  weekEnd: date("week_end").notNull().unique(),
  sections: jsonb("sections").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** People we approached. Edited on /founders. */
export const pipeline = pgTable("pipeline", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  org: text("org").notNull().default(""),
  /** Through whom we reached them. */
  via: text("via").notNull().default(""),
  /** One of PIPELINE_STAGES in src/lib/founders/week.ts. */
  stage: text("stage").notNull().default("Approached"),
  lastContact: date("last_contact"),
  nextStep: text("next_step").notNull().default(""),
  nextDate: date("next_date"),
  notes: text("notes").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Answers sent from a page at appnomics.dev/for/<page> (src/lib/founders/responses.ts). Listed on /founders. */
export const responses = pgTable(
  "responses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The page name in appnomics.dev/for/<page>, such as podiatry. */
    page: text("page").notNull(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    /** [{ label, value }] in the order the page sent them. */
    answers: jsonb("answers").notNull(),
    /** A salted hash of the sender's address, only to limit sends per hour. */
    ipHash: text("ip_hash").notNull(),
    emailed: boolean("emailed").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("responses_created_at_idx").on(t.createdAt)],
);
