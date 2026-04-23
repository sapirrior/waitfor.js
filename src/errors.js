/**
 * Thrown when a waitFor call exceeds its allowed timeout duration.
 */
export class WaitForTimeoutError extends Error {
  /**
   * @param {number} timeoutMs - The duration (in ms) that was exceeded.
   * @param {string} [message] - Optional custom message.
   */
  constructor(timeoutMs, message) {
    super(message ?? `Operation timed out after ${timeoutMs}ms`);
    this.name = "WaitForTimeoutError";
    this.timeoutMs = timeoutMs;

    // Maintain proper stack trace in V8 environments (Node.js, Chrome).
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, WaitForTimeoutError);
    }
  }
}
