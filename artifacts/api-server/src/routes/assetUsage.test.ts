import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { mock, test } from "node:test";
import express from "express";
import type { AuthedUser } from "../middlewares/auth";

let result: unknown = { items: [], total: 0, warnings: [] };
const lookup = mock.fn(async () => {
  if (result instanceof Error) throw result;
  return result;
});
await mock.module("../lib/assetUsage.ts", { namedExports: { findAssetUsage: lookup } });
await mock.module("../lib/storage/speBackend.ts", {
  namedExports: { SpeAssetStorageBackend: class {} },
});
const { default: router } = await import("./assetReplacement");

test("usage HTTP endpoint checks replacement permissions and rejects invalid or incomplete lookups", async () => {
  const app = express();
  app.use((req, _res, next) => {
    const role = req.get("x-test-role");
    if (role) {
      req.authedUser = {
        id: randomUUID(), roles: role === "admin" || role === "editor" ? [role] : [],
        authProvider: role.startsWith("key") ? "api_key" : "native",
        effectiveCapabilities: role === "key-editor" ? ["content.publish"] : [],
      } as AuthedUser;
    }
    req.log = { error() {} } as unknown as typeof req.log;
    next();
  });
  app.use("/api", router);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  // Isolated HTTP test server, not an artifact service.
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/cms/library-assets`;
  const get = (path: string, role?: string) => fetch(`${base}/${path}`, {
    headers: role ? { "x-test-role": role } : {},
  });
  try {
    assert.equal((await get("asset/1/usage")).status, 401);
    assert.equal((await get("asset/1/usage", "reader")).status, 403);
    assert.equal((await get("asset/1/usage", "key-reader")).status, 403);
    assert.equal(lookup.mock.callCount(), 0);
    for (const path of ["unknown/1/usage", "asset/0/usage", "asset/1abc/usage", "asset/2147483648/usage", "media/1/usage"]) {
      assert.equal((await get(path, "admin")).status, 400);
    }
    assert.equal(lookup.mock.callCount(), 0);
    for (const role of ["admin", "editor", "key-editor"]) {
      const response = await get(`media/${randomUUID()}/usage`, role);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.deepEqual(await response.json(), result);
    }
    result = null;
    assert.equal((await get("asset/1/usage", "editor")).status, 404);
    result = new Error("Lookup failed");
    assert.equal((await get("asset/1/usage", "editor")).status, 500);
    result = { items: [], total: 1 }; // A malformed/partial result is not success.
    assert.equal((await get("asset/1/usage", "editor")).status, 500);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }
});
