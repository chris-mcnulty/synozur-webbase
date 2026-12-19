import { pgTable, text, timestamp, index, integer } from "drizzle-orm/pg-core";

// No link or plaintext contact fields. A consumed draft keeps only a retry
// tombstone through its original deadline. Rate buckets share the expiry sweep.
export const enquiryDrafts = pgTable(
  "enquiry_drafts",
  {
    key: text("key").primaryKey(),
    tokenHash: text("token_hash").unique(),
    nonce: text("nonce"),
    payload: text("payload"),
    attempts: integer("attempts").default(1).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("enquiry_expiry").on(t.expiresAt)],
);
