import { test } from "node:test";
import assert from "node:assert/strict";
import { createSuggestionGuard } from "./suggestion-guard";

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("applies a suggestion while its image is still open", async () => {
  const guard = createSuggestionGuard("A");
  const applied: string[] = [];
  const ok = await guard.run("A", async () => "title A", (v) => applied.push(v));
  assert.equal(ok, true);
  assert.deepEqual(applied, ["title A"]);
});

test("A requested → closed → B opened: A's late reply is dropped", async () => {
  const guard = createSuggestionGuard("A");
  const draft: { owner: string; title: string } = { owner: "A", title: "Image: Slide3" };
  const reply = deferred<string>();
  const pending = guard.run("A", () => reply.promise, (t) => {
    draft.title = t;
  });
  guard.setActive(null); // close A
  guard.setActive("B"); // open B
  draft.owner = "B";
  draft.title = "Image: Picture2A";
  reply.resolve("Minneapolis skyline");
  assert.equal(await pending, false);
  assert.equal(draft.title, "Image: Picture2A");
});

test("A requested → closed: reply is dropped even with nothing open", async () => {
  const guard = createSuggestionGuard("A");
  const reply = deferred<string>();
  let applied = false;
  const pending = guard.run("A", () => reply.promise, () => {
    applied = true;
  });
  guard.setActive(null);
  reply.resolve("late");
  assert.equal(await pending, false);
  assert.equal(applied, false);
});

test("errors for a stale image are not reported", async () => {
  const guard = createSuggestionGuard("A");
  const reply = deferred<string>();
  let errors = 0;
  const pending = guard.run("A", () => reply.promise, () => {}, () => errors++);
  guard.setActive("B");
  reply.reject(new Error("boom"));
  assert.equal(await pending, false);
  assert.equal(errors, 0);
});
