import { pgTable, text, timestamp, jsonb, index, primaryKey } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

export const runtimeSamplesTable = pgTable("runtime_samples", {
  instance: text("instance").notNull(),
  sampledAt: timestamp("sampled_at", { withTimezone: true }).notNull(),
  metrics: jsonb("metrics").notNull(),
}, t => [
  primaryKey({ columns: [t.instance, t.sampledAt] }),
  index("runtime_samples_time_idx").on(t.sampledAt),
]);
export const insertRuntimeSampleSchema = createInsertSchema(runtimeSamplesTable);
export type RuntimeSample = typeof runtimeSamplesTable.$inferSelect;
