import { WaitForTimeoutError } from "./errors.js"; // same src/ directory

export { WaitForTimeoutError };

/**
 * Awaits a promise or async function with a timeout, optional fallback,
 * and optional AbortSignal support.
 *
 * @template T
 * @param {Promise<T> | (() => Promise<T>)} promiseOrFunction
 *   A Promise, or a function that returns a Promise (called immediately).
 * @param {number} timeoutMs
 *   Maximum milliseconds to wait. Values <= 0 cause an immediate timeout.
 * @param {{ message?: string, fallback?: any, signal?: AbortSignal }} [options]
 * @returns {Promise<T>}
 */
export default function waitFor(promiseOrFunction, timeoutMs, options = {}) {
  const { message, fallback, signal } = options;
  const hasFallback = "fallback" in options;

  // Reject immediately if the signal is already aborted before we even start.
  if (signal?.aborted) {
    return Promise.reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
  }

  // Resolve the input into a Promise. Catch synchronous throws from functions.
  let targetPromise;
  try {
    targetPromise =
      typeof promiseOrFunction === "function"
        ? promiseOrFunction()
        : promiseOrFunction;

    // Wrap non-Promise values so Promise.resolve handles them gracefully.
    targetPromise = Promise.resolve(targetPromise);
  } catch (syncError) {
    return Promise.reject(syncError);
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let timeoutId = null;
    let abortHandler = null;

    // Settle exactly once — prevents double-resolution from race conditions.
    function settle(fn, value) {
      if (settled) return;
      settled = true;

      // Always clean up the timer, regardless of how we settled.
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }

      // Clean up the abort listener if we registered one.
      if (abortHandler !== null && signal) {
        signal.removeEventListener("abort", abortHandler);
        abortHandler = null;
      }

      fn(value);
    }

    // Set up the timeout. For timeoutMs <= 0 it fires on the next tick,
    // giving no real opportunity for the promise to win the race.
    timeoutId = setTimeout(() => {
      if (hasFallback) {
        settle(resolve, fallback);
      } else {
        settle(reject, new WaitForTimeoutError(timeoutMs, message));
      }
    }, timeoutMs <= 0 ? 0 : timeoutMs);

    // Listen for abort events that arrive mid-execution.
    if (signal) {
      abortHandler = () => {
        settle(reject, signal.reason ?? new DOMException("Aborted", "AbortError"));
      };
      signal.addEventListener("abort", abortHandler, { once: true });
    }

    // Wire up the actual promise.
    targetPromise.then(
      (result) => settle(resolve, result),
      (error)  => settle(reject, error),
    );
  });
}
