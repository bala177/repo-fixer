/**
 * Rate Limiter - Token Bucket Pattern
 * - Prevent npm registry DoS
 * - Per-resource limits
 * - Automatic token replenishment
 */

const { createLogger } = require("../logger");

/**
 * Create rate limiter
 * @param {object} options
 * @param {number} options.capacity - Bucket capacity (default: 100)
 * @param {number} options.refillRatePerSecond - Tokens per second (default: 10)
 * @param {string} options.traceId - Trace ID
 * @returns {object} Rate limiter instance
 */
function createRateLimiter(options = {}) {
  const { capacity = 100, refillRatePerSecond = 10, traceId = "rl-" + Date.now() } = options;

  const logger = createLogger(traceId);
  const buckets = new Map();
  const blockedUntil = new Map();

  /**
   * Check if operation is allowed
   * @param {string} resource - Resource identifier (e.g., 'npm_registry')
   * @param {number} tokens - Tokens required (default: 1)
   * @returns {object} { allowed: bool, waitMs: number, tokensAvailable: number }
   */
  function checkLimit(resource, tokens = 1) {
    const now = Date.now();

    // Check if resource is blocked
    if (blockedUntil.has(resource)) {
      const unblockTime = blockedUntil.get(resource);
      if (now < unblockTime) {
        const waitMs = unblockTime - now;
        logger.warn(`Rate limit: ${resource} blocked for ${waitMs}ms`, {
          resource,
          waitMs,
        });
        return { allowed: false, waitMs, tokensAvailable: 0 };
      } else {
        blockedUntil.delete(resource);
      }
    }

    // Initialize bucket if needed
    if (!buckets.has(resource)) {
      buckets.set(resource, {
        tokens: capacity,
        lastRefill: now,
      });
    }

    const bucket = buckets.get(resource);

    // Refill tokens
    const timePassed = (now - bucket.lastRefill) / 1000;
    const tokensToAdd = timePassed * refillRatePerSecond;
    bucket.tokens = Math.min(capacity, bucket.tokens + tokensToAdd);
    bucket.lastRefill = now;

    // Check if enough tokens
    if (bucket.tokens >= tokens) {
      bucket.tokens -= tokens;
      logger.debug(`Rate limit: ${resource} allowed`, {
        resource,
        tokens,
        remaining: bucket.tokens.toFixed(2),
      });
      return { allowed: true, waitMs: 0, tokensAvailable: bucket.tokens };
    } else {
      // Not enough tokens - calculate wait time
      const neededTokens = tokens - bucket.tokens;
      const waitSeconds = neededTokens / refillRatePerSecond;
      const waitMs = waitSeconds * 1000;

      logger.warn(`Rate limit: ${resource} rate limited (need ${neededTokens.toFixed(2)} tokens)`, {
        resource,
        tokens: tokens,
        available: bucket.tokens.toFixed(2),
        waitMs: Math.ceil(waitMs),
      });

      return { allowed: false, waitMs: Math.ceil(waitMs), tokensAvailable: bucket.tokens };
    }
  }

  /**
   * Block resource temporarily
   * @param {string} resource - Resource to block
   * @param {number} durationMs - Block duration (default: 60000 = 60s)
   */
  function blockResource(resource, durationMs = 60000) {
    const unblockTime = Date.now() + durationMs;
    blockedUntil.set(resource, unblockTime);

    logger.warn(`Rate limiter: ${resource} blocked for ${durationMs}ms`, {
      resource,
      durationMs,
    });
  }

  /**
   * Reset rate limiter for resource
   * @param {string} resource - Resource to reset
   */
  function reset(resource) {
    if (resource) {
      buckets.delete(resource);
      blockedUntil.delete(resource);
      logger.debug(`Rate limiter reset for ${resource}`, { resource });
    } else {
      buckets.clear();
      blockedUntil.clear();
      logger.info("Rate limiter reset for all resources");
    }
  }

  /**
   * Get status of all resources
   * @returns {object} Status map
   */
  function getStatus() {
    const now = Date.now();
    const status = {};

    for (const [resource, bucket] of buckets) {
      status[resource] = {
        tokens: bucket.tokens.toFixed(2),
        capacity,
        refillRatePerSecond,
        blocked: blockedUntil.has(resource),
        unblockAt: blockedUntil.get(resource) || null,
      };
    }

    return status;
  }

  return {
    checkLimit,
    blockResource,
    reset,
    getStatus,
  };
}

module.exports = {
  createRateLimiter,
};
