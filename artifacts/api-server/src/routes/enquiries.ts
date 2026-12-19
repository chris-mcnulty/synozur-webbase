import express, { type ErrorRequestHandler, type Router } from "express";
import { z } from "zod";
import {
  CreateEnquiryDraftBody,
  CreateEnquiryDraftHeader,
  SubmitContactBody,
} from "@workspace/api-zod";
import spec from "../../../../lib/api-spec/enquiry.json";
import { siteOrigin } from "../lib/siteOrigin";
import {
  allowAttempt,
  purgeDrafts,
  createDraft,
  readDraft,
  claimDraft,
  challengeFor,
} from "../lib/enquiryStore";
import { verifyTurnstile, isTurnstileActive } from "../lib/turnstile";
import { deliverContact } from "./forms";
import { reviewPage } from "./reviewPage";

const fields = CreateEnquiryDraftBody.strict()
  .transform((data) => ({
    ...data,
    name: data.name.trim(),
    company: data.company.trim(),
    message: data.message.trim(),
  }))
  .pipe(CreateEnquiryDraftBody)
  .refine(
    (d) =>
      !/[\r\n]/.test(d.name + d.company) &&
      !Object.values(d).some((v) => v.includes("\0")),
  );
const lookup = z.object({ token: z.string().regex(/^[\w-]{43}$/) }).strict();
const confirmation = lookup.extend({
  data: fields,
  confirm: z.literal(true),
  marketingOptIn: z.boolean().default(false),
  website: z.literal(""),
  turnstileToken: z.string().min(1).max(2048),
});
const labels = {
  general: "General inquiry",
  consulting: "Consulting engagement",
  partnership: "Partnership",
  "software-support": "Software support",
};

// Mounted before permissive site CORS, analytics, auth and general body parsing.
export function enquiryRouter(
  deps = {
    verify: verifyTurnstile,
    deliver: deliverContact,
    active: isTurnstileActive,
  },
): Router {
  const router = express.Router({ caseSensitive: true, strict: true });
  const origin =
    process.env.NODE_ENV !== "production" && process.env.REPLIT_DEV_DOMAIN
      ? `https://${process.env.REPLIT_DEV_DOMAIN}`
      : siteOrigin();
  const siteKey = process.env.VITE_TURNSTILE_SITE_KEY;
  router.get("/openapi.json", (_req, res) => {
    res.json(spec);
  });
  router.use((_req, res, next) => {
    res.set({
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "X-Frame-Options": "DENY",
    });
    next();
  });
  router.get("/review", (_req, res) => {
    res.removeHeader("Content-Security-Policy-Report-Only");
    res.set(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'unsafe-inline' https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com; style-src 'unsafe-inline'; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
    );
    res.type("html").send(reviewPage);
  });
  router.use(
    async (req, res, next) => {
      if (req.method !== "POST") {
        res.sendStatus(404);
        return;
      }
      if (!req.is("application/json")) {
        res.status(415).json({ error: "JSON required" });
        return;
      }
      if (req.path !== "/drafts" && req.get("origin") !== origin) {
        res.status(403).json({ error: "Open the original link" });
        return;
      }
      await purgeDrafts();
      const send = req.path === "/send";
      // Bound aggregate work even when traffic is distributed across IPs.
      const bucket = send ? "send" : req.path === "/open" ? "open" : "draft";
      if (
        !(await allowAttempt("all", "total:" + bucket, send ? 200 : 1000)) ||
        !(await allowAttempt(req.ip ?? "unknown", bucket, send ? 5 : 20))
      ) {
        res
          .set("Retry-After", "600")
          .status(429)
          .json({ error: "Too many attempts. Try again in ten minutes." });
        return;
      }
      next();
    },
    express.json({ limit: "32kb", inflate: false }),
  );
  router.post("/drafts", async (req, res) => {
    if (req.get("User-Permission") !== "granted") {
      res.status(403).json({ error: "Explicit user permission required" });
      return;
    }
    const headers = CreateEnquiryDraftHeader.safeParse({
      "User-Permission": req.get("User-Permission"),
      "Idempotency-Key": req.get("Idempotency-Key"),
    });
    const body = fields.safeParse(req.body);
    if (!headers.success || !body.success) {
      res.status(400).json({
        error: "Check required fields and UUID key",
        fields: body.error?.issues.map((i) => i.path[0] ?? "body"),
      });
      return;
    }
    const draft = await createDraft(headers.data["Idempotency-Key"], body.data);
    if (!draft) {
      res.status(409).json({ error: "Key unavailable" });
      return;
    }
    res.status(201).json({
      status: "draft",
      expiresAt: draft.expiresAt,
      reviewUrl: `${origin}/api/enquiries/review#${draft.token}`,
    });
  });
  router.post("/open", async (req, res) => {
    const parsed = lookup.safeParse(req.body);
    const draft = parsed.success && (await readDraft(parsed.data.token));
    if (!draft) {
      res.status(410).json({ error: "Link invalid, expired or already used." });
      return;
    }
    res.json({ ...draft, siteKey: deps.active() ? siteKey : null });
  });
  router.post("/send", async (req, res) => {
    const parsed = confirmation.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: "Check all fields, confirmation and bot check." });
      return;
    }
    const { token, data, turnstileToken, marketingOptIn } = parsed.data;
    const contact = SubmitContactBody.parse({
      ...data,
      message: `[${labels[data.inquiryType]}]\n\n${data.message}`,
      website: "",
      turnstileToken,
    });
    if (!deps.active() || !siteKey) {
      res.status(503).json({ error: "Bot check unavailable. Nothing sent." });
      return;
    }
    if (
      !(await deps.verify(turnstileToken, req.ip ?? null, {
        hostname: new URL(origin).hostname,
        challenge: challengeFor(token),
      }))
    ) {
      res.status(403).json({ error: "Bot check failed. Please try again." });
      return;
    }
    if (!(await claimDraft(token))) {
      res.status(410).json({ error: "Link expired or already used." });
      return;
    }
    try {
      await deps.deliver(req, { ...contact, marketingOptIn });
      res.json({ status: "received" });
    } catch {
      res.status(502).json({
        error:
          "Receipt could not be confirmed. Do not resend; contact us to check.",
      });
    }
  });
  router.use((_req, res) => {
    res.sendStatus(404);
  });
  const safeError: ErrorRequestHandler = (err, _req, res, _next) => {
    const status = [400, 413, 415].includes(err.status) ? err.status : 503;
    res.status(status).json({
      error: status === 503 ? "Service unavailable" : "Invalid request body",
    });
  };
  router.use(safeError);
  return router;
}
