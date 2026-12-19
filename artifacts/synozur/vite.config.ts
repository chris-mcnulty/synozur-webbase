import { buyerRoute, withInitialPage } from "../../lib/public-pages/index.mjs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";

const rawPort = process.env.PORT;

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH;

if (!basePath) {
  throw new Error(
    "BASE_PATH environment variable is required but was not provided.",
  );
}

// In production, the platform's reverse proxy fronts both this SPA and the
// API server on a single domain (`/api/*` -> api-server, everything else
// -> SPA). When running `vite dev` or `vite preview` directly (local
// development outside the Replit dev domain, or the CI Playwright job),
// there is no such proxy, so we wire one up inline when
// `E2E_API_PROXY_TARGET` is set. This makes /api/* calls from the SPA
// reach the api-server in the same way the platform proxy does in prod.
const apiProxyTarget = process.env.E2E_API_PROXY_TARGET;
const proxyConfig = apiProxyTarget
  ? {
      "/api": {
        target: apiProxyTarget,
        changeOrigin: true,
      },
      "/.well-known": {
        target: apiProxyTarget,
        changeOrigin: true,
      },
      "/oauth": {
        target: apiProxyTarget,
        changeOrigin: true,
      },
    }
  : undefined;

// Mirror the two canonical case-study 301 redirects in `vite dev` so direct
// HTTP requests and browser refreshes in preview match production `server.mjs`.
const DEV_CASE_STUDY_REDIRECTS: Record<string, string> = {
  "/case-studies/energy-company-reinvents-employee-expereince-and-effectiveness":
    "/case-studies/energy-company-reinvents-employee-experience-and-effectiveness",
  "/case-studies/ai-&-governance-acceleration-for-private-equity":
    "/case-studies/ai-and-governance-acceleration-for-private-equity",
};

function devCaseStudyRedirectsPlugin() {
  return {
    name: "dev-case-study-redirects",
    configureServer(server: { middlewares: { use: (fn: (req: { url?: string; method?: string }, res: { statusCode: number; setHeader: (k: string, v: string) => void; end: () => void }, next: () => void) => void) => void } }) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || (req.method && req.method !== "GET" && req.method !== "HEAD")) {
          return next();
        }
        const qIndex = req.url.indexOf("?");
        const rawPath = qIndex >= 0 ? req.url.slice(0, qIndex) : req.url;
        const qs = qIndex >= 0 ? req.url.slice(qIndex) : "";
        let decodedPath = rawPath;
        try {
          decodedPath = decodeURIComponent(rawPath);
        } catch {
          decodedPath = rawPath;
        }
        const normalized = (decodedPath.replace(/\/+$/, "") || "/").toLowerCase();
        const target = DEV_CASE_STUDY_REDIRECTS[normalized];
        if (target && target !== normalized) {
          res.statusCode = 301;
          res.setHeader("Location", target + qs);
          res.end();
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  base: basePath,
  plugins: [
    devCaseStudyRedirectsPlugin(),
    {
      name: "public-summary",
      apply: "serve",
      async transformIndexHtml(shell, context) {
        const path = context.originalUrl?.split("?")[0] ?? context.path;
        if (!buyerRoute(path)) return shell;
        try {
          const res = await fetch(`http://127.0.0.1:8080/api/seo/page?path=${encodeURIComponent(path)}`, {signal:AbortSignal.timeout(4000)});
          if (res.ok) return withInitialPage(shell, await res.text());
        } catch { /* Vite must still boot without the API during development. */ }
        return shell;
      },
    },
    react(),
    tailwindcss(),
    runtimeErrorOverlay(),
    ...(process.env.NODE_ENV !== "production" &&
    process.env.REPL_ID !== undefined
      ? [
          await import("@replit/vite-plugin-cartographer").then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, ".."),
            }),
          ),
          await import("@replit/vite-plugin-dev-banner").then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@assets": path.resolve(import.meta.dirname, "..", "..", "attached_assets"),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  server: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
    ...(proxyConfig ? { proxy: proxyConfig } : {}),
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
    ...(proxyConfig ? { proxy: proxyConfig } : {}),
  },
});
