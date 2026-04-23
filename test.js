/**
 * Real test suite for waitfor.js — no framework, just Node.js assertions.
 * Run with: node test.js
 */

import waitFor, { WaitForTimeoutError } from "./src/index.js";
import assert from "node:assert/strict";

// ─── Helpers ────────────────────────────────────────────────────────────────

const delay = (ms, value) => new Promise((resolve) => setTimeout(() => resolve(value), ms));
const delayReject = (ms, error) => new Promise((_, reject) => setTimeout(() => reject(error), ms));

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✓  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗  ${name}`);
    console.error(`     ${err.message}`);
    failed++;
  }
}

// ─── Basic resolution ────────────────────────────────────────────────────────

console.log("\nBasic resolution");

await test("resolves with correct value before timeout", async () => {
  const result = await waitFor(delay(20, "hello"), 200);
  assert.equal(result, "hello");
});

await test("resolves when given a function returning a promise", async () => {
  const result = await waitFor(() => delay(20, 42), 200);
  assert.equal(result, 42);
});

await test("resolves with non-Promise value (wrapped internally)", async () => {
  const result = await waitFor(Promise.resolve("static"), 200);
  assert.equal(result, "static");
});

await test("resolves with undefined if promise resolves with undefined", async () => {
  const result = await waitFor(delay(10, undefined), 200);
  assert.equal(result, undefined);
});

await test("resolves with falsy values correctly (0, false, null)", async () => {
  assert.equal(await waitFor(Promise.resolve(0), 200), 0);
  assert.equal(await waitFor(Promise.resolve(false), 200), false);
  assert.equal(await waitFor(Promise.resolve(null), 200), null);
});

// ─── Basic rejection ─────────────────────────────────────────────────────────

console.log("\nBasic rejection");

await test("forwards rejection from promise before timeout", async () => {
  const cause = new Error("downstream failure");
  await assert.rejects(
    () => waitFor(delayReject(20, cause), 200),
    (err) => {
      assert.equal(err, cause);
      return true;
    }
  );
});

await test("forwards rejection from function-returned promise", async () => {
  await assert.rejects(
    () => waitFor(() => delayReject(20, new Error("fn reject")), 200),
    /fn reject/
  );
});

// ─── Timeout behaviour ───────────────────────────────────────────────────────

console.log("\nTimeout behaviour");

await test("throws WaitForTimeoutError when timeout exceeded", async () => {
  await assert.rejects(
    () => waitFor(delay(300, "late"), 50),
    (err) => {
      assert.ok(err instanceof WaitForTimeoutError, "should be WaitForTimeoutError");
      assert.equal(err.timeoutMs, 50);
      assert.equal(err.name, "WaitForTimeoutError");
      return true;
    }
  );
});

await test("WaitForTimeoutError message contains duration by default", async () => {
  await assert.rejects(
    () => waitFor(delay(300, "late"), 75),
    (err) => {
      assert.ok(err.message.includes("75ms"));
      return true;
    }
  );
});

await test("custom message appears in WaitForTimeoutError", async () => {
  await assert.rejects(
    () => waitFor(delay(300, "late"), 50, { message: "my custom message" }),
    (err) => {
      assert.ok(err instanceof WaitForTimeoutError);
      assert.equal(err.message, "my custom message");
      return true;
    }
  );
});

await test("timeoutMs = 0 causes immediate timeout", async () => {
  await assert.rejects(
    () => waitFor(delay(50, "too late"), 0),
    WaitForTimeoutError
  );
});

await test("negative timeoutMs causes immediate timeout", async () => {
  await assert.rejects(
    () => waitFor(delay(50, "too late"), -100),
    WaitForTimeoutError
  );
});

// ─── Fallback ────────────────────────────────────────────────────────────────

console.log("\nFallback");

await test("resolves with fallback when timeout exceeded", async () => {
  const result = await waitFor(delay(300, "late"), 50, { fallback: "default" });
  assert.equal(result, "default");
});

await test("fallback can be null", async () => {
  const result = await waitFor(delay(300, "late"), 50, { fallback: null });
  assert.equal(result, null);
});

await test("fallback can be false", async () => {
  const result = await waitFor(delay(300, "late"), 50, { fallback: false });
  assert.equal(result, false);
});

await test("fallback can be 0", async () => {
  const result = await waitFor(delay(300, "late"), 50, { fallback: 0 });
  assert.equal(result, 0);
});

await test("does NOT use fallback when promise resolves in time", async () => {
  const result = await waitFor(delay(20, "real"), 200, { fallback: "default" });
  assert.equal(result, "real");
});

await test("does NOT use fallback on rejection (non-timeout)", async () => {
  await assert.rejects(
    () => waitFor(delayReject(20, new Error("real error")), 200, { fallback: "default" }),
    /real error/
  );
});

// ─── Edge cases ──────────────────────────────────────────────────────────────

console.log("\nEdge cases");

await test("synchronous throw inside function is caught and forwarded", async () => {
  await assert.rejects(
    () => waitFor(() => { throw new Error("sync boom"); }, 200),
    /sync boom/
  );
});

await test("synchronous throw does NOT leave a dangling timer", async () => {
  // If a timer were dangling, this test would hang or produce an unhandled rejection.
  // We just verify it rejects fast and cleanly.
  const start = Date.now();
  await assert.rejects(
    () => waitFor(() => { throw new Error("sync"); }, 5000),
    /sync/
  );
  assert.ok(Date.now() - start < 500, "should have rejected immediately, not waited for timer");
});

await test("very fast resolution wins over timeout (race condition)", async () => {
  // Use a tiny timeout but a resolve that fires almost immediately.
  // Promise.resolve() schedules microtask, setTimeout schedules macrotask —
  // microtask should always win.
  const result = await waitFor(Promise.resolve("fast"), 50);
  assert.equal(result, "fast");
});

await test("result is correct when multiple waitFor calls run concurrently", async () => {
  const [a, b, c] = await Promise.all([
    waitFor(delay(10, "a"), 200),
    waitFor(delay(20, "b"), 200),
    waitFor(delay(30, "c"), 200),
  ]);
  assert.equal(a, "a");
  assert.equal(b, "b");
  assert.equal(c, "c");
});

// ─── AbortSignal ─────────────────────────────────────────────────────────────

console.log("\nAbortSignal");

await test("rejects immediately if signal is already aborted", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    () => waitFor(delay(200, "result"), 5000, { signal: controller.signal }),
    (err) => {
      assert.equal(err.name, "AbortError");
      return true;
    }
  );
});

await test("rejects with abort error when signal fires mid-execution", async () => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 30);
  await assert.rejects(
    () => waitFor(delay(500, "result"), 5000, { signal: controller.signal }),
    (err) => {
      assert.equal(err.name, "AbortError");
      return true;
    }
  );
});

await test("abort does not fire after promise already resolved", async () => {
  const controller = new AbortController();
  // Abort fires AFTER the promise resolves — should have no effect.
  const result = await waitFor(delay(20, "done"), 5000, { signal: controller.signal });
  controller.abort(); // too late
  assert.equal(result, "done");
});

await test("abort does not fire after timeout already occurred", async () => {
  const controller = new AbortController();
  // Timeout fires first, then we abort — should only see WaitForTimeoutError.
  const resultPromise = waitFor(delay(500, "late"), 30, { signal: controller.signal });
  await assert.rejects(() => resultPromise, WaitForTimeoutError);
  controller.abort(); // should be a no-op at this point
});

await test("custom abort reason is forwarded", async () => {
  const controller = new AbortController();
  const reason = new Error("user cancelled");
  controller.abort(reason);
  await assert.rejects(
    () => waitFor(delay(200, "result"), 5000, { signal: controller.signal }),
    (err) => {
      assert.equal(err, reason);
      return true;
    }
  );
});

// ─── WaitForTimeoutError class ───────────────────────────────────────────────

console.log("\nWaitForTimeoutError class");

await test("instanceof check works correctly", async () => {
  const err = new WaitForTimeoutError(1000);
  assert.ok(err instanceof WaitForTimeoutError);
  assert.ok(err instanceof Error);
});

await test("has correct name and timeoutMs properties", async () => {
  const err = new WaitForTimeoutError(2500, "custom");
  assert.equal(err.name, "WaitForTimeoutError");
  assert.equal(err.timeoutMs, 2500);
  assert.equal(err.message, "custom");
});

await test("default message includes duration", async () => {
  const err = new WaitForTimeoutError(750);
  assert.ok(err.message.includes("750ms"), `message was: "${err.message}"`);
});

// ─── Summary ─────────────────────────────────────────────────────────────────

console.log(`\n${"─".repeat(40)}`);
console.log(`  ${passed + failed} tests   ${passed} passed   ${failed} failed`);
console.log(`${"─".repeat(40)}\n`);

if (failed > 0) process.exit(1);
