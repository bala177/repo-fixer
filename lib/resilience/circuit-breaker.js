/**
 * Circuit Breaker Pattern
 * - Prevents cascading failures
 * - States: CLOSED (normal) → OPEN (failing) → HALF_OPEN (testing)
 * - Auto-recovery after timeout
 * - Metrics tracking
 */

const { createLogger } = require("../logger");

const STATES = {
  CLOSED: "CLOSED", // Normal operation
  OPEN: "OPEN", // Failing, reject calls
  HALF_OPEN: "HALF_OPEN", // Testing recovery
};

/**
 * Circuit Breaker for protecting service calls
 * @param {object} options
 * @param {number} options.failureThreshold - Failures before opening (default: 5)
 * @param {number} options.successThreshold - Successes to close (default: 3)
 * @param {number} options.resetTimeoutMs - Time before half-open (default: 30000)
 * @param {string} options.name - Circuit breaker name
 * @param {string} options.traceId - Trace ID for logging
 * @returns {object} Circuit breaker instance
 */
function createCircuitBreaker(options = {}) {
  const { failureThreshold = 5, successThreshold = 3, resetTimeoutMs = 30000, name = "breaker", traceId = "cb-" + Date.now() } = options;

  const logger = createLogger(traceId);

  let state = STATES.CLOSED;
  let failureCount = 0;
  let successCount = 0;
  let lastFailureTime = null;
  let nextAttemptTime = null;

  // Metrics
  const metrics = {
    totalCalls: 0,
    successfulCalls: 0,
    failedCalls: 0,
    rejectedCalls: 0,
    lastStateChange: new Date(),
    stateChanges: [],
  };

  /**
   * Execute operation through circuit breaker
   * @param {function} operation - Async operation
   * @param {string} operationName - Name for logging
   * @returns {Promise} Operation result
   */
  async function execute(operation, operationName = "operation") {
    metrics.totalCalls++;

    // Check if circuit is open
    if (state === STATES.OPEN) {
      const now = Date.now();

      if (now < nextAttemptTime) {
        metrics.rejectedCalls++;
        const waitMs = nextAttemptTime - now;

        logger.warn(`Circuit breaker OPEN for ${name}, rejecting call to ${operationName}`, {
          name,
          state,
          operationName,
          waitMs,
          rejectedCount: metrics.rejectedCalls,
        });

        throw new Error(`Circuit breaker OPEN (${name}). Retry after ${Math.ceil(waitMs / 1000)}s`);
      } else {
        // Attempt half-open
        changeState(STATES.HALF_OPEN);
        logger.info(`Circuit breaker HALF_OPEN for ${name}, testing recovery`, {
          name,
          state: STATES.HALF_OPEN,
        });
      }
    }

    try {
      const result = await operation();
      onSuccess(operationName);
      return result;
    } catch (error) {
      onFailure(error, operationName);
      throw error;
    }
  }

  /**
   * Handle successful call
   * @param {string} operationName - Operation name
   */
  function onSuccess(operationName) {
    metrics.successfulCalls++;
    failureCount = 0; // Reset failures

    if (state === STATES.HALF_OPEN) {
      successCount++;

      if (successCount >= successThreshold) {
        changeState(STATES.CLOSED);
        successCount = 0;

        logger.info(`Circuit breaker CLOSED for ${name}, recovery successful`, {
          name,
          state: STATES.CLOSED,
          operationName,
        });
      } else {
        logger.debug(`Circuit breaker HALF_OPEN, success ${successCount}/${successThreshold}`, {
          name,
          state,
          successCount,
          successThreshold,
        });
      }
    }
  }

  /**
   * Handle failed call
   * @param {Error} error - Error from operation
   * @param {string} operationName - Operation name
   */
  function onFailure(error, operationName) {
    metrics.failedCalls++;
    failureCount++;
    lastFailureTime = Date.now();

    logger.error(`Operation failed: ${operationName} (failure ${failureCount}/${failureThreshold})`, {
      name,
      operationName,
      failureCount,
      failureThreshold,
      error: error.message,
    });

    if (state === STATES.HALF_OPEN) {
      // Immediately open if half-open fails
      changeState(STATES.OPEN);
      successCount = 0;

      logger.error(`Circuit breaker OPEN for ${name}, half-open test failed`, {
        name,
        state: STATES.OPEN,
        operationName,
        error: error.message,
      });
    } else if (failureCount >= failureThreshold && state === STATES.CLOSED) {
      // Open circuit after threshold
      changeState(STATES.OPEN);
      nextAttemptTime = Date.now() + resetTimeoutMs;

      logger.error(`Circuit breaker OPEN for ${name}, failure threshold reached`, {
        name,
        state: STATES.OPEN,
        failureCount,
        failureThreshold,
        resetTimeoutMs,
      });
    }
  }

  /**
   * Change circuit state
   * @param {string} newState - New state
   */
  function changeState(newState) {
    const oldState = state;
    state = newState;
    metrics.lastStateChange = new Date();
    metrics.stateChanges.push({
      timestamp: new Date(),
      from: oldState,
      to: newState,
    });
  }

  /**
   * Get circuit breaker status
   * @returns {object} Current status
   */
  function getStatus() {
    return {
      name,
      state,
      failureCount,
      successCount,
      lastFailureTime,
      nextAttemptTime,
      metrics: { ...metrics },
    };
  }

  /**
   * Reset circuit breaker
   */
  function reset() {
    changeState(STATES.CLOSED);
    failureCount = 0;
    successCount = 0;
    lastFailureTime = null;
    nextAttemptTime = null;

    logger.info(`Circuit breaker RESET for ${name}`, { name });
  }

  return {
    execute,
    getStatus,
    reset,
    get state() {
      return state;
    },
    STATES,
  };
}

module.exports = {
  createCircuitBreaker,
  STATES,
};
