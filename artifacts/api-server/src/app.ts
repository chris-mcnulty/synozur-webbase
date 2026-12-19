import { enquiryRouter } from "./routes/enquiries";
import { buyerRoute } from "../../../lib/public-pages/index.mjs";
import express, { type Express } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { wixRedirectMiddleware, lookupRedirect, recordHit } from "./lib/wixRedirects";
import { careersRedirectMiddleware } from "./lib/careersRedirect";
import { shortLinkRedirectMiddleware } from "./middlewares/shortLinkRedirect";
import { trafficCrawlerMiddleware } from "./middlewares/trafficCrawler";
import { socialBotRendererMiddleware } from "./middlewares/socialBotRenderer";
import { agentBotRendererMiddleware } from "./middlewares/agentBotRenderer";
import { attachUserIfPresent } from "./middlewares/auth";
import { handleLlmsTxt, handleRobots, handleSitemap } from "./routes/seo";
import { handlePolarisRss } from "./routes/polaris";
import oauthRouter from "./routes/oauth";
import { matchIndexNowKeyPath } from "./lib/seoSubmit";
import { securityHeadersMiddleware } from "./lib/securityHeaders";
import { spaFallbackMiddleware } from "./middlewares/spaFallback";
import { boardPageGuard } from "./lib/board";
import { attachSharedAccess } from "./lib/privatePages/sharedAccess";

const app: Express = express();

app.set("trust proxy", true);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return { statusCode: res.statusCode };
      },
    },
  }),
);

// Security headers via helmet (#155 / launch readiness L4). CSP runs in
// Report-Only mode by default; flip to enforcing with CSP_ENFORCE=1 once
// the violation stream is empty for two consecutive days. Must come before
// any handler that writes a response so the headers are set on every reply.
app.use(securityHeadersMiddleware());
app.use("/api/enquiries", enquiryRouter());

app.use(cors({ credentials: true, origin: true }));
app.use(cookieParser());
// #221 / #263 — Capture the raw body buffer alongside the parsed JSON so
// downstream webhook handlers can verify HMAC/ECDSA signatures against the
// exact bytes the platform signed. Used by the SendGrid event webhook
// (#221) and the HubSpot subscription webhook (#263). The buffer is a
// tiny reference attached to `req` (no copy) so this is essentially free
// for non-webhook traffic; signature handlers that want a string just
// call `.toString("utf8")`.
app.use(
  express.json({
    limit: "2mb",
    verify: (req, _res, buf) => {
      (req as unknown as { rawBody?: Buffer }).rawBody = buf;
    },
  }),
);
// CSP violation reports use the application/csp-report media type per the
// spec; modern Chromium also accepts application/reports+json. Both are
// parsed as JSON and routed through the same body parser.
app.use(express.json({ type: ["application/csp-report", "application/reports+json"], limit: "64kb" }));
app.use(express.urlencoded({ extended: true }));

// Native session resolver — populates `req.authedUser` and `req.session` if a
// valid `sid` cookie is present.
app.use(attachUserIfPresent);
app.use(attachSharedAccess);
app.use(boardPageGuard);

// Branded short links (aka.synozur.com/<slug>). Runs before any other host
// handling so a `aka.synozur.com/foo` request never falls through to the
// marketing SPA shell or the wix-redirects table on a different host. The
// middleware short-circuits when `req.hostname` doesn't match a configured
// short-link host (default `aka.synozur.com`), so other hosts pay nothing.
app.use(shortLinkRedirectMiddleware());

// Wix URL redirects — runs before all routing so bookmarked /post/* etc. paths
// 301 to their new home without ever reaching the SPA shell. Skips /api/*.
app.use(wixRedirectMiddleware());

// Public redirect-lookup endpoint used by the synozur server.mjs SPA server.
// The reverse-proxy routes the catch-all "/" to server.mjs, so the middleware
// above never fires for paths like /post/* that aren't in the api-server path
// list. server.mjs calls this endpoint before serving the SPA shell so those
// paths also get properly redirected.
app.get("/api/redirect-lookup", async (req, res) => {
  const rawPath = typeof req.query.path === "string" ? req.query.path : "/";
  try {
    const hit = await lookupRedirect(rawPath);
    if (!hit) {
      res.json({ redirect: null });
      return;
    }
    void recordHit(hit.id);
    res.json({ redirect: { target: hit.targetPath, statusCode: hit.statusCode } });
  } catch {
    res.json({ redirect: null });
  }
});
// #223 — Careers host-vs-redirect toggle. Mounted after the wix legacy
// redirector so its 301s win when a /careers tail also has a wix mapping,
// but before the SPA shell so the user never lands on the in-app careers
// pages while the admin has flipped the section to redirect mode.
app.use(careersRedirectMiddleware());

// Social-bot OG renderer — intercepts link-preview crawlers (LinkedIn, Slack,
// Twitter/X, Facebook, Discord, etc.) and returns a minimal HTML document with
// page-specific OG + Twitter Card tags looked up from the DB. Real browsers and
// search crawlers pass straight through unchanged.
app.use((req,res,next) => {
  if (buyerRoute(req.path)) res.vary("User-Agent");
  next();
});
app.use(socialBotRendererMiddleware());

// Agent / search-bot prerenderer — secondary net for dev and any direct
// api-server hits that bypass the synozur edge (server.mjs).  In production
// server.mjs intercepts Googlebot/GPTBot/Bingbot/etc. before they reach here;
// in development they arrive directly and would otherwise get the bare SPA
// shell.  This middleware detects "ai" and "search" bot categories (and generic
// non-JS HTTP fetchers on DB-backed artifact paths) and serves the
// content-rich document produced by buildAgentPageHtml instead.
// The SPA fallback includes the same public summary for every client on these paths.
const agents = agentBotRendererMiddleware();
app.use((req,res,next) => buyerRoute(req.path) ? next() : agents(req,res,next));

// Traffic crawler logging — records pageviews for identified bot UAs hitting
// HTML routes (humans are tracked separately via the client beacon). Runs
// after wixRedirects so redirected requests aren't double-counted. Skips
// /api/*, static assets, and non-GET requests.
app.use(trafficCrawlerMiddleware());

// Site-root SEO artifacts. Also available under /api/* via the router below.
app.get("/sitemap.xml", handleSitemap);
app.get("/robots.txt", handleRobots);
app.get("/llms.txt", handleLlmsTxt);

// OAuth 2.0 / OIDC provider — mounted at site root so /.well-known/* and
// /oauth/* are available at the origin directly (RFC 8414 + OIDC Discovery).
// Must come before /api/ so these paths aren't shadowed.
app.use(oauthRouter);

// IndexNow key-validation file. Served at /<key>.txt so search engines can
// verify ownership before accepting bulk submissions. We check the path via
// matchIndexNowKeyPath (which enforces the 8-128 hex-char format) rather than
// using an inline regex in the route pattern, because Express v5 / path-to-regexp
// v8 no longer supports inline capture-group regexes in route parameters.
app.use((req, res, next) => {
  if (req.method !== "GET") return next();
  const key = matchIndexNowKeyPath(req.path);
  if (!key) return next();
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.send(key);
});

// Podcast feed at the canonical site-root URL so directories (Apple, Spotify,
// Amazon Music) can consume it without an `/api/` prefix. The same handler is
// also available under /api/polaris/rss.xml via the router below (#101).
app.get("/polaris/rss.xml", handlePolarisRss);

app.use("/api", router);

// SPA fallback — fires for any request not handled above. In dev it proxies
// to the Synozur Vite dev server; in production it serves the pre-built
// index.html from artifacts/synozur/dist/public so the React SPA boots
// normally for human visitors on content paths the api-server now owns
// (e.g. /insights/:slug, /solutions/:slug).  The socialBotRendererMiddleware
// above already short-circuits for social crawlers before this is reached.
app.use(spaFallbackMiddleware());

export default app;
