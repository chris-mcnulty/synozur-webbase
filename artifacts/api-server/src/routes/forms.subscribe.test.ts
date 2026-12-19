/**
 * Route tests for POST /api/forms/subscribe and GET /api/forms/subscribe/confirm
 * covering Polaris subscriber name persistence through double-opt-in confirmation
 * to visitor welcome emails and HubSpot contact sync.
 *
 * Run with:
 *   pnpm --filter @workspace/api-server run test:forms-subscribe
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mock, test } from "node:test";
import type { AddressInfo } from "node:net";
import express from "express";
import { eq } from "drizzle-orm";
import * as database from "@workspace/db";

assert.notEqual(process.env.NODE_ENV, "production", "Disposable development fixtures only");

delete process.env["REPLIT_CONNECTORS_HOSTNAME"];
delete process.env["FORMS_WEBHOOK_URL"];
process.env["EMAIL_DISABLED"] = "1";

let fixtureDb = database.db;
await mock.module("@workspace/db", {
  namedExports: {
    ...database,
    db: new Proxy(database.db, {
      get(_target, key) {
        const value = Reflect.get(fixtureDb, key);
        return typeof value === "function" ? value.bind(fixtureDb) : value;
      },
    }),
  },
});

await mock.module("../lib/turnstile.ts", {
  namedExports: {
    isTurnstileActive: () => false,
    verifyTurnstile: async () => true,
  },
});

await mock.module("../lib/geoIp.ts", {
  namedExports: {
    lookupCountryCode: async () => "US",
    isEuCountry: () => false,
  },
});

interface SubscriptionConfirmEmailCall {
  to: string;
  confirmUrl: string;
}

interface InternalNotificationCall {
  formType: "contact" | "subscribe" | "start";
  submissionId: number;
  email: string | null;
  name: string | null;
  payload: Record<string, unknown>;
}

interface VisitorConfirmationCall {
  formType: "contact" | "subscribe" | "start";
  email: string;
  name: string | null;
}

const subscriptionConfirmCalls: SubscriptionConfirmEmailCall[] = [];
const internalNotificationCalls: InternalNotificationCall[] = [];
const visitorConfirmationCalls: VisitorConfirmationCall[] = [];
const pendingAsyncEffects: Array<Promise<unknown>> = [];

function trackEffect<T>(promise: Promise<T>): Promise<T> {
  pendingAsyncEffects.push(promise);
  return promise;
}

async function flushAsyncEffects(): Promise<void> {
  while (pendingAsyncEffects.length > 0) {
    const batch = pendingAsyncEffects.splice(0, pendingAsyncEffects.length);
    await Promise.all(batch);
  }
}

await mock.module("../lib/email.ts", {
  namedExports: {
    sendSubscriptionConfirmation: (args: SubscriptionConfirmEmailCall) =>
      trackEffect(
        Promise.resolve().then(() => {
          subscriptionConfirmCalls.push(args);
          return { status: "ok" as const, error: null };
        }),
      ),
    sendInternalNotification: (args: InternalNotificationCall) =>
      trackEffect(
        Promise.resolve().then(() => {
          internalNotificationCalls.push(args);
          return { status: "ok" as const, error: null };
        }),
      ),
    sendVisitorConfirmation: (
      formType: "contact" | "subscribe" | "start",
      email: string,
      name: string | null,
    ) =>
      trackEffect(
        Promise.resolve().then(() => {
          visitorConfirmationCalls.push({ formType, email, name });
          return { status: "ok" as const, error: null };
        }),
      ),
  },
});

const realHubspotSync = await import("../lib/hubspotSync");
type EnqueueContactArgs = Parameters<typeof realHubspotSync.enqueueContactSubmission>[0];
const hubspotEnqueueCalls: EnqueueContactArgs[] = [];

await mock.module("../lib/hubspotSync.ts", {
  namedExports: {
    ...realHubspotSync,
    enqueueContactSubmission: (args: EnqueueContactArgs) =>
      trackEffect(
        (async () => {
          hubspotEnqueueCalls.push(args);
          await realHubspotSync.enqueueContactSubmission(args);
        })(),
      ),
  },
});

const { default: formsRouter } = await import("./forms");
const rollback = new Error("Rollback disposable subscribe fixtures");

function resetSpies(): void {
  subscriptionConfirmCalls.length = 0;
  internalNotificationCalls.length = 0;
  visitorConfirmationCalls.length = 0;
  hubspotEnqueueCalls.length = 0;
  pendingAsyncEffects.length = 0;
}

test("Polaris subscriber names persist on form_submissions and survive DOI confirmation to welcome email and HubSpot sync", async (t) => {
  try {
    await database.db.transaction(async (tx) => {
      fixtureDb = tx as unknown as typeof database.db;

      // Enable HubSpot sync strictly within this rolled-back transaction so
      // enqueueContactSubmission persists hubspot_sync_events rows for verification.
      await tx.delete(database.siteSettingsTable);
      await tx.insert(database.siteSettingsTable).values({
        id: 1,
        hubspotEnabled: true,
        hubspotFormToggles: {},
      });

      const app = express();
      app.use(express.json());
      app.use("/api", formsRouter);

      const server = app.listen(0, "127.0.0.1");
      await new Promise<void>((resolve) => server.once("listening", resolve));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;

      try {
        await t.test(
          "POST /api/forms/subscribe stores combined name and normalized payload, and GET /confirm forwards them",
          async () => {
            resetSpies();
            const tag = randomUUID().slice(0, 8);
            const rawEmail = `Ada.Lovelace+${tag}@Example.Invalid`;
            const normalizedEmail = `ada.lovelace+${tag}@example.invalid`;

            const subRes = await fetch(`${base}/forms/subscribe`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                email: rawEmail,
                firstName: "  Ada  ",
                lastName: "  Lovelace  ",
                source: "polaris",
              }),
            });
            assert.equal(subRes.status, 200, await subRes.clone().text());
            const subJson = (await subRes.json()) as { ok: boolean; id: number };
            assert.equal(subJson.ok, true);
            assert.ok(subJson.id > 0);
            await flushAsyncEffects();

            // Verify persisted form_submissions row.
            const [submission] = await tx
              .select()
              .from(database.formSubmissionsTable)
              .where(eq(database.formSubmissionsTable.id, subJson.id));
            assert.ok(submission, "form_submissions row must be persisted");
            assert.equal(submission.formType, "subscribe");
            assert.equal(submission.email, normalizedEmail);
            assert.equal(submission.name, "Ada Lovelace");
            const storedPayload = submission.payload as Record<string, unknown>;
            assert.equal(storedPayload["source"], "polaris");
            assert.equal(storedPayload["firstName"], "Ada");
            assert.equal(storedPayload["lastName"], "Lovelace");

            // Verify subscriber row is pending with source=polaris.
            const [pendingSub] = await tx
              .select()
              .from(database.subscribersTable)
              .where(eq(database.subscribersTable.email, normalizedEmail));
            assert.ok(pendingSub, "subscribers row must be created");
            assert.equal(pendingSub.status, "pending");
            assert.equal(pendingSub.source, "polaris");
            assert.ok(pendingSub.confirmationTokenHash, "confirmation token hash must be stored");

            // Verify DOI email + internal notification fired, while welcome email and HubSpot sync wait for confirm.
            assert.equal(subscriptionConfirmCalls.length, 1);
            assert.equal(subscriptionConfirmCalls[0]!.to, normalizedEmail);
            assert.equal(internalNotificationCalls.length, 1);
            assert.equal(internalNotificationCalls[0]!.name, "Ada Lovelace");
            assert.equal(internalNotificationCalls[0]!.payload["firstName"], "Ada");
            assert.equal(internalNotificationCalls[0]!.payload["lastName"], "Lovelace");
            assert.equal(visitorConfirmationCalls.length, 0, "Welcome email must wait for DOI confirmation");
            assert.equal(hubspotEnqueueCalls.length, 0, "HubSpot sync must wait for DOI confirmation");

            // Extract signed token from confirmation URL and complete DOI confirmation.
            const confirmUrl = new URL(subscriptionConfirmCalls[0]!.confirmUrl);
            const token = confirmUrl.searchParams.get("token");
            assert.ok(token, "Confirmation URL must include a token query parameter");

            const confirmRes = await fetch(
              `${base}/forms/subscribe/confirm?token=${encodeURIComponent(token)}`,
            );
            assert.equal(confirmRes.status, 200);
            const confirmHtml = await confirmRes.text();
            assert.match(confirmHtml, /Subscription confirmed/);
            await flushAsyncEffects();

            // Verify subscriber transitioned to confirmed.
            const [confirmedSub] = await tx
              .select()
              .from(database.subscribersTable)
              .where(eq(database.subscribersTable.email, normalizedEmail));
            assert.ok(confirmedSub);
            assert.equal(confirmedSub.status, "confirmed");
            assert.equal(confirmedSub.confirmationTokenHash, null);

            // Verify visitor welcome email received the stored combined name.
            assert.equal(visitorConfirmationCalls.length, 1);
            assert.deepEqual(visitorConfirmationCalls[0], {
              formType: "subscribe",
              email: normalizedEmail,
              name: "Ada Lovelace",
            });

            // Verify HubSpot enqueue call received the stored name and Polaris payload.
            assert.equal(hubspotEnqueueCalls.length, 1);
            const hsCall = hubspotEnqueueCalls[0]!;
            assert.equal(hsCall.formType, "subscribe");
            assert.equal(hsCall.submissionId, subJson.id);
            assert.equal(hsCall.email, normalizedEmail);
            assert.equal(hsCall.name, "Ada Lovelace");
            assert.equal(hsCall.marketingOptIn, true);
            assert.equal(hsCall.payload["source"], "polaris");
            assert.equal(hsCall.payload["firstName"], "Ada");
            assert.equal(hsCall.payload["lastName"], "Lovelace");
            assert.equal(hsCall.payload["doiConfirmed"], true);

            // Verify queued hubspot_sync_events rows carry split firstname/lastname.
            const syncEvents = await tx
              .select()
              .from(database.hubspotSyncEventsTable)
              .where(eq(database.hubspotSyncEventsTable.contactEmail, normalizedEmail));
            const upsertEvent = syncEvents.find((e) => e.kind === "contact.upsert");
            assert.ok(upsertEvent, "contact.upsert sync event must be queued");
            const upsertPayload = upsertEvent.payload as {
              submissionId?: number;
              formType?: string;
              properties?: Record<string, unknown>;
            };
            assert.equal(upsertPayload.submissionId, subJson.id);
            assert.equal(upsertPayload.formType, "subscribe");
            assert.equal(upsertPayload.properties?.["email"], normalizedEmail);
            assert.equal(upsertPayload.properties?.["firstname"], "Ada");
            assert.equal(upsertPayload.properties?.["lastname"], "Lovelace");
            assert.equal(upsertPayload.properties?.["lifecyclestage"], "subscriber");
            assert.equal(upsertPayload.properties?.["synozur_form_type"], "subscribe");
            assert.equal(upsertPayload.properties?.["synozur_marketing_opt_in"], "true");

            const timelineEvent = syncEvents.find(
              (e) => e.kind === "timeline.synozur_newsletter_subscribed",
            );
            assert.ok(timelineEvent, "newsletter timeline event must be queued");
          },
        );

        await t.test(
          "firstName-only subscribe persists single name and forwards firstname-only to HubSpot",
          async () => {
            resetSpies();
            const tag = randomUUID().slice(0, 8);
            const email = `grace+${tag}@example.invalid`;

            const subRes = await fetch(`${base}/forms/subscribe`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                email,
                firstName: "  Grace  ",
                source: "polaris",
              }),
            });
            assert.equal(subRes.status, 200);
            const subJson = (await subRes.json()) as { ok: boolean; id: number };
            await flushAsyncEffects();

            const [submission] = await tx
              .select()
              .from(database.formSubmissionsTable)
              .where(eq(database.formSubmissionsTable.id, subJson.id));
            assert.ok(submission);
            assert.equal(submission.name, "Grace");
            const storedPayload = submission.payload as Record<string, unknown>;
            assert.equal(storedPayload["firstName"], "Grace");
            assert.equal(storedPayload["lastName"], undefined);
            assert.equal(storedPayload["source"], "polaris");

            const token = new URL(subscriptionConfirmCalls[0]!.confirmUrl).searchParams.get("token");
            assert.ok(token);
            const confirmRes = await fetch(
              `${base}/forms/subscribe/confirm?token=${encodeURIComponent(token)}`,
            );
            assert.equal(confirmRes.status, 200);
            await flushAsyncEffects();

            assert.equal(visitorConfirmationCalls.length, 1);
            assert.equal(visitorConfirmationCalls[0]!.name, "Grace");
            assert.equal(hubspotEnqueueCalls.length, 1);
            assert.equal(hubspotEnqueueCalls[0]!.name, "Grace");

            const syncEvents = await tx
              .select()
              .from(database.hubspotSyncEventsTable)
              .where(eq(database.hubspotSyncEventsTable.contactEmail, email));
            const upsertEvent = syncEvents.find((e) => e.kind === "contact.upsert");
            assert.ok(upsertEvent);
            const props = (upsertEvent.payload as { properties?: Record<string, unknown> }).properties;
            assert.equal(props?.["firstname"], "Grace");
            assert.equal(props?.["lastname"], undefined);
          },
        );

        await t.test(
          "subscribe without names persists null name and still confirms to welcome email and HubSpot",
          async () => {
            resetSpies();
            const tag = randomUUID().slice(0, 8);
            const email = `noname+${tag}@example.invalid`;

            const subRes = await fetch(`${base}/forms/subscribe`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                email,
                source: "polaris",
              }),
            });
            assert.equal(subRes.status, 200);
            const subJson = (await subRes.json()) as { ok: boolean; id: number };
            await flushAsyncEffects();

            const [submission] = await tx
              .select()
              .from(database.formSubmissionsTable)
              .where(eq(database.formSubmissionsTable.id, subJson.id));
            assert.ok(submission);
            assert.equal(submission.name, null);

            const token = new URL(subscriptionConfirmCalls[0]!.confirmUrl).searchParams.get("token");
            assert.ok(token);
            const confirmRes = await fetch(
              `${base}/forms/subscribe/confirm?token=${encodeURIComponent(token)}`,
            );
            assert.equal(confirmRes.status, 200);
            await flushAsyncEffects();

            assert.equal(visitorConfirmationCalls.length, 1);
            assert.equal(visitorConfirmationCalls[0]!.name, null);
            assert.equal(hubspotEnqueueCalls.length, 1);
            assert.equal(hubspotEnqueueCalls[0]!.name, null);

            const syncEvents = await tx
              .select()
              .from(database.hubspotSyncEventsTable)
              .where(eq(database.hubspotSyncEventsTable.contactEmail, email));
            const upsertEvent = syncEvents.find((e) => e.kind === "contact.upsert");
            assert.ok(upsertEvent);
            const props = (upsertEvent.payload as { properties?: Record<string, unknown> }).properties;
            assert.equal(props?.["firstname"], undefined);
            assert.equal(props?.["lastname"], undefined);
          },
        );
      } finally {
        await new Promise<void>((resolve, reject) =>
          server.close((err) => (err ? reject(err) : resolve())),
        );
      }

      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  } finally {
    fixtureDb = database.db;
    await database.pool.end();
  }
});
