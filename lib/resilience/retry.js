/**
 * Retry Logic with Exponential Backoff & Jitter
 * - Automatic retry on transient failures
 * - Exponential backoff: 200ms → 400ms → 800ms
 * - Jitter to prevent thundering herd
 * - Configurable max attempts
 * - Timeout handling
 */

const { createLogger } = require("../logger");

/**
 * Retry an operation with exponential backoff
 * @param {object} options
 * @param {number} options.maxAttempts - Max retry attempts (default: 3)
 * @param {number} options.initialDelayMs - Initial delay in ms (default: 200)
 * @param {number} options.maxDelayMs - Max delay in ms (default: 8000)
 * @param {number} options.backoffMultiplier - Backoff multiplier (default: 2)
 * @param {string} options.traceId - Trace ID for logging
 * @param {function} options.onRetry - Callback on retry
 * @returns {function} Retry wrapper
 */
function createRetrier(options = {}) {
  const { maxAttempts = 3, initialDelayMs = 200, maxDelayMs = 8000, backoffMultiplier = 2, traceId = "retry-" + Date.now(), onRetry = null } = options;

  const logger = createLogger(traceId);

  /**
   * Execute operation with retry
   * @param {function} operation - Async operation to retry
   * @param {string} operationName - Name for logging
   * @returns {Promise} Operation result
   */
  return async function execute(operation, operationName = "operation") {
    let lastError;
    let delay = initialDelayMs;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        logger.debug(`Executing ${operationName} (attempt ${attempt}/${maxAttempts})`);
        const result = await operation();

        if (attempt > 1) {
          logger.info(`${operationName} succeeded after ${attempt} attempts`, {
            operationName,
            attempts: attempt,
          });
        }

        return result;
      } catch (error) {
        lastError = error;

        // Check if error is retryable
        const isRetryable = isRetryableError(error);

        if (!isRetryable) {
          logger.error(`${operationName} failed with non-retryable error: ${error.message}`, {
            operationName,
            attempt,
            error: error.message,
            code: error.code,
            retryable: false,
          });
          throw error;
        }

        if (attempt === maxAttempts) {
          logger.error(`${operationName} failed after ${maxAttempts} attempts`, {
            operationName,
            attempts: maxAttempts,
            lastError: error.message,
          });
          throw error;
        }

        // Calculate backoff with jitter
        const jitter = Math.random() * delay * 0.1; // 10% jitter
        const waitTime = Math.min(delay + jitter, maxDelayMs);

        logger.warn(`${operationName} failed, retrying in ${Math.round(waitTime)}ms`, {
          operationName,
          attempt,
          error: error.message,
          code: error.code,
          waitMs: Math.round(waitTime),
        });

        if (onRetry) {
          onRetry({
            operationName,
            attempt,
            error,
            nextDelayMs: Math.round(waitTime),
          });
        }

        // Wait before retry
        await sleep(waitTime);

        // Increase delay for next attempt
        delay = Math.min(delay * backoffMultiplier, maxDelayMs);
      }
    }

    throw lastError;
  };
}

/**
 * Determine if error is retryable
 * @param {Error} error - Error to check
 * @returns {boolean} Whether error is retryable
 */
function isRetryableError(error) {
  const retryableErrors = [
    "ECONNREFUSED", // Connection refused
    "ECONNRESET", // Connection reset
    "ETIMEDOUT", // Timeout
    "EHOSTUNREACH", // Host unreachable
    "ENETUNREACH", // Network unreachable
    "ENOTFOUND", // DNS not found (transient)
  ];

  const retryableStatus = [408, 429, 500, 502, 503, 504];

  // Check error code
  if (error.code && retryableErrors.includes(error.code)) {
    return true;
  }

  // Check HTTP status
  if (error.status && retryableStatus.includes(error.status)) {
    return true;
  }

  // Check error message
  if (error.message && /timeout|connection|ECONNREFUSED|ETIMEDOUT/i.test(error.message)) {
    return true;
  }

  return false;
}

/**
 * Sleep helper
 * @param {number} ms - Milliseconds to sleep
 * @returns {Promise} Promise that resolves after delay
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = {
  createRetrier,
  isRetryableError,
  sleep,
};
