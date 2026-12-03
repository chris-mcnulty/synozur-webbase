/**
 * Synozur WebBase's server-only Orion connection.
 * Only the retired production origin is migrated; preview/custom bases remain
 * explicit configuration. Missing configuration must still fail at the caller.
 */
export function resolveOrionBaseUrl(configured: string | undefined): string {
  const base = (configured ?? "").replace(/\/$/, "");
  if (!base) return base;
  const url = new URL(base);
  if (url.origin === "https://models.synozur.com") {
    url.hostname = "orion.synozur.com";
    return url.toString().replace(/\/$/, "");
  }
  return base;
}

export function fetchOrionDirect(
  url: string,
  portalKey: string,
  signal: AbortSignal,
): Promise<Response> {
  // Never depend on forwarding Authorization across a hostname redirect.
  // Unexpected redirects fail the refresh, preserving the last good snapshot.
  return fetch(url, {
    headers: { Authorization: `ApiKey ${portalKey}` },
    signal,
    redirect: "error",
  });
}
