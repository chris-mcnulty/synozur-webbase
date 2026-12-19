/**
 * Integration + unit tests for path and landing-page traffic filters.
 *
 * Exercises:
 *   - normalizePathFilter() edge cases (root "/", trailing slashes, full URLs, partial slugs)
 *   - Exact path, normalized/case-insensitive path, partial path, and root "/" filtering
 *   - pageType=landing-page matching historical pageviews stored with page_type = 'other'
 *     against active (non-deleted) rows in landing_pages
 *   - Consistency across overview, by-property, timeseries, pages, sources, devices,
 *     countries, ai-crawlers, utms, events, and all three CSV exports
 *
 * Run with:
 *   pnpm --filter @workspace/api-server run test:traffic-filters
 */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import {
  db,
  pool,
  usersTable,
  rolesTable,
  userRoles,
  sessionsTable,
  trafficPropertiesTable,
  trafficSessionsTable,
  trafficPageviewsTable,
  trafficEventsTable,
  landingPagesTable,
} from "@workspace/db";
import app from "../../app";
import { createSession } from "../../lib/sessions";
import { normalizePathFilter } from "./traffic";

interface TestContext {
  tag: string;
  userId: string;
  cookie: string;
  baseUrl: string;
  server: http.Server;
  propertyId: string;
  propertySlug: string;
  landingPageIds: string[];
  activeLandingSlug: string;
  deletedLandingSlug: string;
  insightPath: string;
}

async function ensureAdminRoleId(): Promise<string> {
  const existing = await db.query.rolesTable.findFirst({
    where: eq(rolesTable.name, "admin"),
  });
  if (existing) return existing.id;
  const [created] = await db
    .insert(rolesTable)
    .values({ name: "admin" })
    .returning({ id: rolesTable.id });
  return created!.id;
}

async function makeAdminUser(tag: string): Promise<string> {
  const [u] = await db
    .insert(usersTable)
    .values({
      email: `traffic-filter-test-${tag}@example.invalid`,
      displayName: "Traffic Filter Test Admin",
      authProvider: "test",
      externalSubject: `traffic-filter-${tag}`,
    })
    .returning({ id: usersTable.id });
  const roleId = await ensureAdminRoleId();
  await db.insert(userRoles).values({ userId: u!.id, roleId });
  return u!.id;
}

async function setupContext(tag: string): Promise<TestContext> {
  const userId = await makeAdminUser(tag);
  const { token } = await createSession({
    userId,
    userAgent: `traffic-filter-test/${tag}`,
    ip: "127.0.0.1",
  });

  const propertySlug = `t-flt-${tag}`;
  const [property] = await db
    .insert(trafficPropertiesTable)
    .values({
      slug: propertySlug,
      name: `Test Filter ${tag}`,
      isDefault: false,
      isActive: true,
    })
    .returning({ id: trafficPropertiesTable.id });

  const activeLandingSlug = `lp-filter-${tag}`;
  const deletedLandingSlug = `lp-deleted-${tag}`;
  const insightPath = `/insights/ai-guide-${tag}`;

  const [activeLp] = await db
    .insert(landingPagesTable)
    .values({
      slug: activeLandingSlug,
      title: `Active LP ${tag}`,
      status: "published",
    })
    .returning({ id: landingPagesTable.id });

  const [deletedLp] = await db
    .insert(landingPagesTable)
    .values({
      slug: deletedLandingSlug,
      title: `Deleted LP ${tag}`,
      status: "archived",
      deletedAt: new Date(),
    })
    .returning({ id: landingPagesTable.id });

  const now = new Date();
  const seenAt = new Date(now.getTime() - 2 * 60 * 60 * 1000);

  // Session A: human visiting active landing page (stored historically as pageType='other') + home "/"
  const [sessA] = await db
    .insert(trafficSessionsTable)
    .values({
      sessionHash: `sess-a-${tag}`,
      firstSeenAt: seenAt,
      lastSeenAt: seenAt,
      pageviewCount: 2,
      deviceType: "desktop",
      browserName: "Chrome",
      osName: "macOS",
      ipHash: `ip-a-${tag}`,
      country: "US",
      landingPath: `/${activeLandingSlug}`,
      referrerHost: "chatgpt.com",
      trafficSource: "ai",
      utmSource: "newsletter",
      utmMedium: "email",
      utmCampaign: `launch-${tag}`,
      isBot: false,
      sourceSystem: propertySlug,
    })
    .returning({ id: trafficSessionsTable.id });

  await db.insert(trafficPageviewsTable).values([
    {
      sessionId: sessA!.id,
      viewedAt: seenAt,
      path: `/${activeLandingSlug}`,
      pageType: "other", // historical landing-page pageview
      title: `Active LP ${tag}`,
      sourceSystem: propertySlug,
      pageviewCount: 1,
    },
    {
      sessionId: sessA!.id,
      viewedAt: seenAt,
      path: "/",
      pageType: "home",
      title: "Home",
      sourceSystem: propertySlug,
      pageviewCount: 1,
    },
  ]);

  await db.insert(trafficEventsTable).values([
    {
      sessionId: sessA!.id,
      occurredAt: seenAt,
      path: `/${activeLandingSlug}`,
      eventName: "cta_click",
      properties: { button: "book-demo" },
    },
    {
      sessionId: sessA!.id,
      occurredAt: seenAt,
      path: "/",
      eventName: "nav_click",
      properties: { link: "about" },
    },
  ]);

  // Session B: human visiting an insight page + a soft-deleted landing page slug
  const [sessB] = await db
    .insert(trafficSessionsTable)
    .values({
      sessionHash: `sess-b-${tag}`,
      firstSeenAt: seenAt,
      lastSeenAt: seenAt,
      pageviewCount: 2,
      deviceType: "mobile",
      browserName: "Safari",
      osName: "iOS",
      ipHash: `ip-b-${tag}`,
      country: "GB",
      landingPath: insightPath,
      referrerHost: "google.com",
      trafficSource: "organic",
      utmSource: "seo",
      utmMedium: "organic-social",
      utmCampaign: `blog-${tag}`,
      isBot: false,
      sourceSystem: propertySlug,
    })
    .returning({ id: trafficSessionsTable.id });

  await db.insert(trafficPageviewsTable).values([
    {
      sessionId: sessB!.id,
      viewedAt: seenAt,
      path: insightPath,
      pageType: "insight-detail",
      title: "AI Guide",
      sourceSystem: propertySlug,
      pageviewCount: 1,
    },
    {
      sessionId: sessB!.id,
      viewedAt: seenAt,
      path: `/${deletedLandingSlug}`,
      pageType: "other",
      title: "Deleted LP",
      sourceSystem: propertySlug,
      pageviewCount: 1,
    },
  ]);

  await db.insert(trafficEventsTable).values([
    {
      sessionId: sessB!.id,
      occurredAt: seenAt,
      path: insightPath,
      eventName: "article_share",
      properties: { network: "linkedin" },
    },
  ]);

  // Session C: AI crawler visiting active landing page (with full URL + trailing slash) + insight page
  const [sessC] = await db
    .insert(trafficSessionsTable)
    .values({
      sessionHash: `sess-c-${tag}`,
      firstSeenAt: seenAt,
      lastSeenAt: seenAt,
      pageviewCount: 2,
      deviceType: "bot",
      browserName: "GPTBot",
      osName: "Other",
      ipHash: `ip-c-${tag}`,
      country: "US",
      landingPath: `/${activeLandingSlug}`,
      trafficSource: "direct",
      isBot: true,
      botName: "GPTBot",
      botCategory: "ai",
      sourceSystem: propertySlug,
    })
    .returning({ id: trafficSessionsTable.id });

  await db.insert(trafficPageviewsTable).values([
    {
      sessionId: sessC!.id,
      viewedAt: seenAt,
      path: `https://www.synozur.com/${activeLandingSlug}/`,
      pageType: "other",
      title: `Active LP ${tag}`,
      sourceSystem: propertySlug,
      pageviewCount: 1,
    },
    {
      sessionId: sessC!.id,
      viewedAt: seenAt,
      path: insightPath,
      pageType: "insight-detail",
      title: "AI Guide",
      sourceSystem: propertySlug,
      pageviewCount: 1,
    },
  ]);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const cookie = `sid=${encodeURIComponent(token)}`;

  return {
    tag,
    userId,
    cookie,
    baseUrl,
    server,
    propertyId: property!.id,
    propertySlug,
    landingPageIds: [activeLp!.id, deletedLp!.id],
    activeLandingSlug,
    deletedLandingSlug,
    insightPath,
  };
}

async function teardownContext(ctx: TestContext): Promise<void> {
  await new Promise<void>((resolve, reject) =>
    ctx.server.close((err) => (err ? reject(err) : resolve())),
  );
  await db
    .delete(trafficPageviewsTable)
    .where(eq(trafficPageviewsTable.sourceSystem, ctx.propertySlug));
  await db
    .delete(trafficSessionsTable)
    .where(eq(trafficSessionsTable.sourceSystem, ctx.propertySlug));
  await db
    .delete(landingPagesTable)
    .where(inArray(landingPagesTable.id, ctx.landingPageIds));
  await db
    .delete(trafficPropertiesTable)
    .where(eq(trafficPropertiesTable.id, ctx.propertyId));
  await db.delete(sessionsTable).where(eq(sessionsTable.userId, ctx.userId));
  await db.delete(usersTable).where(eq(usersTable.id, ctx.userId));
}

async function getJson<T>(ctx: TestContext, pathWithQuery: string): Promise<T> {
  const res = await fetch(`${ctx.baseUrl}/api${pathWithQuery}`, {
    headers: { Cookie: ctx.cookie, Accept: "application/json" },
  });
  assert.equal(res.status, 200, `Expected 200 for ${pathWithQuery}, got ${res.status}`);
  return (await res.json()) as T;
}

async function getText(ctx: TestContext, pathWithQuery: string): Promise<string> {
  const res = await fetch(`${ctx.baseUrl}/api${pathWithQuery}`, {
    headers: { Cookie: ctx.cookie },
  });
  assert.equal(res.status, 200, `Expected 200 for ${pathWithQuery}, got ${res.status}`);
  return await res.text();
}

test("normalizePathFilter normalizes URLs, slashes, case, and root path", () => {
  assert.equal(normalizePathFilter(undefined), null);
  assert.equal(normalizePathFilter("   "), null);
  assert.deepEqual(normalizePathFilter("/"), { value: "/", exactOnly: true });
  assert.deepEqual(normalizePathFilter("///"), { value: "/", exactOnly: true });
  assert.deepEqual(normalizePathFilter("https://www.synozur.com/"), { value: "/", exactOnly: true });
  assert.deepEqual(normalizePathFilter("https://www.synozur.com/AI-Training/?utm=1#hero"), {
    value: "/ai-training",
    exactOnly: false,
  });
  assert.deepEqual(normalizePathFilter("  /AI-Training/  "), {
    value: "/ai-training",
    exactOnly: false,
  });
  assert.deepEqual(normalizePathFilter("ai-training"), {
    value: "ai-training",
    exactOnly: false,
  });
});

test("path and pageType=landing-page filters scope all traffic endpoints and CSV exports consistently", async () => {
  const tag = randomBytes(4).toString("hex");
  const ctx = await setupContext(tag);
  const baseQs = `days=7&propertySlugs=${encodeURIComponent(ctx.propertySlug)}`;

  try {
    // 1. Exact path filter (mixed case + trailing slash normalization)
    const exactQs = `${baseQs}&path=${encodeURIComponent(`/${ctx.activeLandingSlug.toUpperCase()}/`)}`;

    const exactOverview = await getJson<{
      totals: {
        pageviews: number;
        sessions: number;
        uniqueVisitors: number;
        countries: number;
        activeSessions: number;
      };
    }>(ctx, `/cms/traffic/overview?${exactQs}`);
    assert.equal(exactOverview.totals.pageviews, 1);
    assert.equal(exactOverview.totals.sessions, 1);
    assert.equal(exactOverview.totals.uniqueVisitors, 1);
    assert.equal(exactOverview.totals.countries, 1);
    assert.equal(exactOverview.totals.activeSessions, 1);

    const exactByProp = await getJson<{
      items: Array<{ slug: string; sessions: number; pageviews: number }>;
    }>(ctx, `/cms/traffic/by-property?${exactQs}`);
    assert.equal(exactByProp.items.length, 1);
    assert.equal(exactByProp.items[0]!.sessions, 1);
    assert.equal(exactByProp.items[0]!.pageviews, 1);

    const exactSeries = await getJson<{
      series: Array<{ day: string; pageviews: number; sessions: number }>;
    }>(ctx, `/cms/traffic/timeseries?${exactQs}`);
    assert.equal(exactSeries.series.length, 1);
    assert.equal(exactSeries.series[0]!.pageviews, 1);
    assert.equal(exactSeries.series[0]!.sessions, 1);

    const exactPages = await getJson<{ items: Array<{ path: string; pageviews: number }> }>(
      ctx,
      `/cms/traffic/pages?${exactQs}`,
    );
    assert.deepEqual(
      exactPages.items.map((r) => r.path),
      [`/${ctx.activeLandingSlug}`],
    );

    const exactSources = await getJson<{
      bySource: Array<{ source: string; sessions: number }>;
      byReferrer: Array<{ host: string; sessions: number }>;
      byUtmCampaign: Array<{ campaign: string; sessions: number }>;
    }>(ctx, `/cms/traffic/sources?${exactQs}`);
    assert.deepEqual(exactSources.bySource, [{ source: "ai", sessions: 1 }]);
    assert.deepEqual(
      exactSources.byReferrer.map((r) => r.host),
      ["chatgpt.com"],
    );
    assert.deepEqual(
      exactSources.byUtmCampaign.map((r) => r.campaign),
      [`launch-${tag}`],
    );

    const exactDevices = await getJson<{
      byDevice: Array<{ deviceType: string; sessions: number }>;
      byBrowser: Array<{ browser: string; sessions: number }>;
      byOs: Array<{ os: string; sessions: number }>;
    }>(ctx, `/cms/traffic/devices?${exactQs}`);
    assert.deepEqual(exactDevices.byDevice, [{ deviceType: "desktop", sessions: 1 }]);
    assert.deepEqual(exactDevices.byBrowser, [{ browser: "Chrome", sessions: 1 }]);
    assert.deepEqual(exactDevices.byOs, [{ os: "macOS", sessions: 1 }]);

    const exactCountries = await getJson<{ items: Array<{ country: string; sessions: number }> }>(
      ctx,
      `/cms/traffic/countries?${exactQs}`,
    );
    assert.deepEqual(exactCountries.items, [{ country: "US", sessions: 1 }]);

    const exactUtms = await getJson<{
      bySource: Array<{ value: string; sessions: number }>;
      byMedium: Array<{ value: string; sessions: number }>;
      byCampaign: Array<{ value: string; sessions: number }>;
    }>(ctx, `/cms/traffic/utms?${exactQs}`);
    assert.deepEqual(exactUtms.bySource, [{ value: "newsletter", sessions: 1 }]);
    assert.deepEqual(exactUtms.byMedium, [{ value: "email", sessions: 1 }]);
    assert.deepEqual(exactUtms.byCampaign, [{ value: `launch-${tag}`, sessions: 1 }]);

    const exactAi = await getJson<{
      byBot: Array<{ botName: string; sessions: number; pageviews: number }>;
      fromAiPlatforms: Array<{ host: string; sessions: number }>;
    }>(ctx, `/cms/traffic/ai-crawlers?${exactQs}`);
    assert.equal(exactAi.byBot.length, 1);
    assert.equal(exactAi.byBot[0]!.botName, "GPTBot");
    assert.equal(exactAi.byBot[0]!.sessions, 1);
    assert.equal(exactAi.byBot[0]!.pageviews, 1); // only 1 of GPTBot's 2 pageviews matched
    assert.deepEqual(exactAi.fromAiPlatforms, [{ host: "chatgpt.com", sessions: 1 }]);

    const exactEvents = await getJson<{
      byName: Array<{ eventName: string; total: number; sessions: number }>;
      recent: Array<{ eventName: string; path: string }>;
    }>(ctx, `/cms/traffic/events?${exactQs}`);
    assert.deepEqual(exactEvents.byName, [{ eventName: "cta_click", total: 1, sessions: 1 }]);
    assert.deepEqual(
      exactEvents.recent.map((r) => r.path),
      [`/${ctx.activeLandingSlug}`],
    );

    // All three CSV exports reflect the path filter
    const overviewCsv = await getText(ctx, `/cms/analytics/overview.csv?${exactQs}`);
    const overviewLines = overviewCsv.trim().split(/\r?\n/);
    assert.equal(overviewLines.length, 2);
    assert.match(overviewLines[1]!, /,1,1$/);

    const sessionsCsv = await getText(ctx, `/cms/analytics/sessions.csv?${exactQs}`);
    const sessionLines = sessionsCsv.trim().split(/\r?\n/);
    assert.equal(sessionLines.length, 2);
    assert.ok(sessionLines[1]!.includes(`sess-a-${tag}`));

    const pageviewsCsv = await getText(ctx, `/cms/traffic/export.csv?${exactQs}`);
    const pvLines = pageviewsCsv.trim().split(/\r?\n/);
    assert.equal(pvLines.length, 2);
    assert.ok(pvLines[1]!.includes(`/${ctx.activeLandingSlug}`));

    // 2. Partial path filter (no leading slash)
    const partialQs = `${baseQs}&path=${encodeURIComponent(`ai-guide-${tag}`)}`;
    const partialOverview = await getJson<{ totals: { pageviews: number; sessions: number } }>(
      ctx,
      `/cms/traffic/overview?${partialQs}`,
    );
    assert.equal(partialOverview.totals.pageviews, 1);
    assert.equal(partialOverview.totals.sessions, 1);

    const partialCountries = await getJson<{ items: Array<{ country: string; sessions: number }> }>(
      ctx,
      `/cms/traffic/countries?${partialQs}`,
    );
    assert.deepEqual(partialCountries.items, [{ country: "GB", sessions: 1 }]);

    const partialEvents = await getJson<{ byName: Array<{ eventName: string; total: number }> }>(
      ctx,
      `/cms/traffic/events?${partialQs}`,
    );
    assert.deepEqual(
      partialEvents.byName.map((e) => e.eventName),
      ["article_share"],
    );

    // 3. Root "/" path matches ONLY root "/" (not every path containing "/")
    const rootQs = `${baseQs}&path=${encodeURIComponent("/")}`;
    const rootPages = await getJson<{ items: Array<{ path: string; pageviews: number }> }>(
      ctx,
      `/cms/traffic/pages?${rootQs}`,
    );
    assert.deepEqual(
      rootPages.items.map((r) => r.path),
      ["/"],
    );
    const rootOverview = await getJson<{ totals: { pageviews: number; sessions: number } }>(
      ctx,
      `/cms/traffic/overview?${rootQs}`,
    );
    assert.equal(rootOverview.totals.pageviews, 1);
    assert.equal(rootOverview.totals.sessions, 1);

    // 4. pageType=landing-page matches historical pageType='other' rows for active landing pages
    //    and excludes soft-deleted landing pages and non-landing pages
    const lpQs = `${baseQs}&pageType=landing-page`;
    const lpOverview = await getJson<{
      totals: { pageviews: number; sessions: number; uniqueVisitors: number; countries: number };
    }>(ctx, `/cms/traffic/overview?${lpQs}`);
    assert.equal(lpOverview.totals.pageviews, 1);
    assert.equal(lpOverview.totals.sessions, 1);
    assert.equal(lpOverview.totals.uniqueVisitors, 1);
    assert.equal(lpOverview.totals.countries, 1);

    const lpPages = await getJson<{ items: Array<{ path: string; pageviews: number }> }>(
      ctx,
      `/cms/traffic/pages?${lpQs}`,
    );
    assert.deepEqual(
      lpPages.items.map((r) => r.path),
      [`/${ctx.activeLandingSlug}`],
    );

    const lpSources = await getJson<{ bySource: Array<{ source: string; sessions: number }> }>(
      ctx,
      `/cms/traffic/sources?${lpQs}`,
    );
    assert.deepEqual(lpSources.bySource, [{ source: "ai", sessions: 1 }]);

    const lpDevices = await getJson<{ byDevice: Array<{ deviceType: string; sessions: number }> }>(
      ctx,
      `/cms/traffic/devices?${lpQs}`,
    );
    assert.deepEqual(lpDevices.byDevice, [{ deviceType: "desktop", sessions: 1 }]);

    const lpCountries = await getJson<{ items: Array<{ country: string; sessions: number }> }>(
      ctx,
      `/cms/traffic/countries?${lpQs}`,
    );
    assert.deepEqual(lpCountries.items, [{ country: "US", sessions: 1 }]);

    const lpAi = await getJson<{
      byBot: Array<{ botName: string; sessions: number; pageviews: number }>;
      fromAiPlatforms: Array<{ host: string; sessions: number }>;
    }>(ctx, `/cms/traffic/ai-crawlers?${lpQs}`);
    assert.equal(lpAi.byBot.length, 1);
    assert.equal(lpAi.byBot[0]!.botName, "GPTBot");
    assert.equal(lpAi.byBot[0]!.pageviews, 1);
    assert.deepEqual(lpAi.fromAiPlatforms, [{ host: "chatgpt.com", sessions: 1 }]);

    const lpEvents = await getJson<{ byName: Array<{ eventName: string; total: number }> }>(
      ctx,
      `/cms/traffic/events?${lpQs}`,
    );
    assert.deepEqual(
      lpEvents.byName.map((e) => e.eventName),
      ["cta_click"],
    );

    const lpSessionsCsv = await getText(ctx, `/cms/analytics/sessions.csv?${lpQs}`);
    assert.equal(lpSessionsCsv.trim().split(/\r?\n/).length, 2);

    const lpExportCsv = await getText(ctx, `/cms/traffic/export.csv?${lpQs}`);
    assert.equal(lpExportCsv.trim().split(/\r?\n/).length, 2);
  } finally {
    await teardownContext(ctx);
  }
});

test.after(async () => {
  await pool.end();
});
