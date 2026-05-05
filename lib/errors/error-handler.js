/**
 * Error Handler & Recovery
 * - Standardized error handling across agent
 * - Recovery strategies per error type
 * - Error context propagation
 */

const { createLogger } = require("../logger");
const { getErrorDetails, formatErrorForUser, ERROR_CODES } = require("./error-codes");

/**
 * Create error handler
 * @param {object} options
 * @param {string} options.traceId - Trace ID for logging
 * @param {function} options.onError - Custom error callback
 * @returns {object} Error handler instance
 */
function createErrorHandler(options = {}) {
  const { traceId = "eh-" + Date.now(), onError = null } = options;

  const logger = createLogger(traceId);
  const errorHistory = [];
  const recoveryStrategies = new Map();

  /**
   * Handle error with recovery attempt
   * @param {Error} error - Error to handle
   * @param {string} context - Error context
   * @returns {object} Error details and recovery info
   */
  function handle(error, context = "") {
    const errorDetails = getErrorDetails(error);

    logger.error(`Error handled: ${errorDetails.code}`, {
      code: errorDetails.code,
      message: errorDetails.userMessage,
      context,
      severity: errorDetails.severity,
      timestamp: errorDetails.timestamp,
    });

    // Record error in history
    errorHistory.push({
      ...errorDetails,
      context,
      handledAt: new Date(),
    });

    // Invoke custom callback
    if (onError) {
      try {
        onError(error, errorDetails);
      } catch (callbackError) {
        logger.error("Error in onError callback", { error: callbackError.message });
      }
    }

    // Get recovery strategy
    const recovery = getRecoveryStrategy(errorDetails.code, error);

    return {
      handled: true,
      details: errorDetails,
      recovery,
      userMessage: formatErrorForUser(error),
    };
  }

  /**
   * Get recovery strategy for error
   * @param {string} code - Error code
   * @param {Error} error - Original error
   * @returns {object} Recovery strategy
   */
  function getRecoveryStrategy(code, error) {
    // Check for custom strategy
    if (recoveryStrategies.has(code)) {
      return recoveryStrategies.get(code);
    }

    // Default strategies per error category
    const category = code.substring(0, 1); // E1xxx, E2xxx, etc.

    const defaultStrategies = {
      E1: {
        action: "RETRY",
        delayMs: 2000,
        maxAttempts: 3,
        reason: "NPM command failure - transient, likely retryable",
      },
      E2: {
        action: "RETRY_WITH_BACKOFF",
        delayMs: 5000,
        maxAttempts: 5,
        reason: "Network issue - exponential backoff recommended",
      },
      E3: {
        action: "FAIL_FAST",
        delayMs: 0,
        maxAttempts: 1,
        reason: "Validation error - not retryable",
      },
      E4: {
        action: "CIRCUIT_BREAK",
        delayMs: 30000,
        maxAttempts: 0,
        reason: "Tool failure - circuit breaker should activate",
      },
      E5: {
        action: "FALLBACK",
        delayMs: 1000,
        maxAttempts: 2,
        reason: "LLM unavailable - try fallback provider",
      },
      E6: {
        action: "FAIL_FAST",
        delayMs: 0,
        maxAttempts: 1,
        reason: "Security violation - cannot proceed",
      },
      E7: {
        action: "EXPONENTIAL_BACKOFF",
        delayMs: 5000,
        maxAttempts: 3,
        reason: "Operational error - backoff and retry",
      },
    };

    return (
      defaultStrategies[category] || {
        action: "UNKNOWN",
        delayMs: 1000,
        maxAttempts: 1,
        reason: "Unknown error category",
      }
    );
  }

  /**
   * Register custom recovery strategy
   * @param {string} code - Error code
   * @param {object} strategy - Recovery strategy
   */
  function registerStrategy(code, strategy) {
    recoveryStrategies.set(code, strategy);
    logger.debug(`Registered recovery strategy for ${code}`, { code, strategy });
  }

  /**
   * Get error history
   * @param {object} options - Filter options
   * @returns {array} Error history
   */
  function getHistory(options = {}) {
    let history = [...errorHistory];

    if (options.code) {
      history = history.filter((e) => e.code === options.code);
    }

    if (options.severity) {
      history = history.filter((e) => e.severity === options.severity);
    }

    if (options.since) {
      history = history.filter((e) => new Date(e.timestamp) > options.since);
    }

    if (options.limit) {
      history = history.slice(-options.limit);
    }

    return history;
  }

  /**
   * Clear error history
   */
  function clearHistory() {
    errorHistory.length = 0;
    logger.debug("Error history cleared");
  }

  /**
   * Get error statistics
   * @returns {object} Error statistics
   */
  function getStats() {
    const stats = {
      totalErrors: errorHistory.length,
      byCode: {},
      bySeverity: {},
      byAction: {},
    };

    for (const error of errorHistory) {
      stats.byCode[error.code] = (stats.byCode[error.code] || 0) + 1;
      stats.bySeverity[error.severity] = (stats.bySeverity[error.severity] || 0) + 1;

      const recovery = getRecoveryStrategy(error.code);
      stats.byAction[recovery.action] = (stats.byAction[recovery.action] || 0) + 1;
    }

    return stats;
  }

  return {
    handle,
    getRecoveryStrategy,
    registerStrategy,
    getHistory,
    clearHistory,
    getStats,
    ERROR_CODES,
  };
}

/**
 * Wrap async function with error handling
 * @param {function} fn - Function to wrap
 * @param {object} errorHandler - Error handler instance
 * @param {string} context - Error context
 * @returns {function} Wrapped function
 */
function withErrorHandling(fn, errorHandler, context = "") {
  return async function wrappedFunction(...args) {
    try {
      return await fn(...args);
    } catch (error) {
      const result = errorHandler.handle(error, context);
      throw error; // Re-throw for caller to handle
    }
  };
}

module.exports = {
  createErrorHandler,
  withErrorHandling,
};
