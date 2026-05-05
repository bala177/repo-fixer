/**
 * Multi-LLM Provider Support
 * - Ollama (default, local)
 * - OpenAI (GPT-4, fallback)
 * - Anthropic Claude (fallback)
 * - Automatic failover
 */

const { createLogger } = require("../logger");

/**
 * Create multi-LLM provider
 * @param {object} options
 * @param {string} options.traceId - Trace ID
 * @param {string} options.primaryProvider - Primary provider (default: ollama)
 * @returns {object} Multi-LLM instance
 */
function createMultiLLMProvider(options = {}) {
  const { traceId = "llm-" + Date.now(), primaryProvider = "ollama" } = options;
  const logger = createLogger(traceId);

  // Provider configurations
  const providers = new Map();
  const providerHistory = [];

  /**
   * Register LLM provider
   * @param {object} config
   * @param {string} config.name - Provider name
   * @param {string} config.model - Model to use
   * @param {function} config.call - Function to call LLM
   * @param {number} config.priority - Priority (lower = higher)
   */
  function registerProvider(config) {
    const { name, model, call, priority = 10 } = config;

    providers.set(name, {
      name,
      model,
      call,
      priority,
      available: true,
      failureCount: 0,
      successCount: 0,
      lastUsed: null,
      lastError: null,
    });

    logger.info(`LLM provider registered: ${name}`, { name, model, priority });
  }

  /**
   * Call LLM with automatic fallover
   * @param {object} request
   * @param {string} request.prompt - Prompt to send
   * @param {object} request.context - Context data
   * @param {number} request.temperature - Temperature (default: 0.3)
   * @returns {Promise<object>} LLM response
   */
  async function call(request) {
    const { prompt, context = {}, temperature = 0.3 } = request;

    // Get available providers sorted by priority
    const availableProviders = Array.from(providers.values())
      .filter((p) => p.available)
      .sort((a, b) => a.priority - b.priority);

    if (availableProviders.length === 0) {
      logger.error("No LLM providers available");
      throw new Error("E5001: LLM unavailable - all providers down");
    }

    let lastError;

    for (const provider of availableProviders) {
      try {
        logger.debug(`Calling LLM: ${provider.name}`, {
          provider: provider.name,
          model: provider.model,
          temperature,
        });

        const response = await provider.call({
          prompt,
          model: provider.model,
          temperature,
          context,
        });

        // Success
        provider.successCount++;
        provider.lastUsed = new Date();
        provider.failureCount = 0;

        providerHistory.push({
          provider: provider.name,
          status: "success",
          timestamp: new Date(),
          duration: response.duration || 0,
        });

        logger.info(`LLM call successful: ${provider.name}`, {
          provider: provider.name,
          promptLength: prompt.length,
          responseLength: response.text ? response.text.length : 0,
          duration: response.duration,
        });

        return {
          provider: provider.name,
          model: provider.model,
          ...response,
        };
      } catch (error) {
        lastError = error;
        provider.failureCount++;

        logger.warn(`LLM call failed: ${provider.name}`, {
          provider: provider.name,
          error: error.message,
          failureCount: provider.failureCount,
        });

        providerHistory.push({
          provider: provider.name,
          status: "failure",
          timestamp: new Date(),
          error: error.message,
        });

        // Mark provider unavailable if too many failures
        if (provider.failureCount >= 3) {
          provider.available = false;
          logger.error(`LLM provider disabled: ${provider.name}`, {
            provider: provider.name,
            failureCount: provider.failureCount,
          });
        }

        // Try next provider
        continue;
      }
    }

    // All providers failed
    logger.error("All LLM providers failed", {
      providers: availableProviders.map((p) => p.name),
      lastError: lastError ? lastError.message : "unknown",
    });

    throw new Error(`E5001: All LLM providers failed: ${lastError?.message || "unknown error"}`);
  }

  /**
   * Get provider status
   * @returns {object} Status of all providers
   */
  function getStatus() {
    const status = {};

    for (const [name, provider] of providers) {
      status[name] = {
        available: provider.available,
        model: provider.model,
        successCount: provider.successCount,
        failureCount: provider.failureCount,
        lastUsed: provider.lastUsed,
        successRate: provider.successCount + provider.failureCount > 0 ? ((provider.successCount / (provider.successCount + provider.failureCount)) * 100).toFixed(2) : 0,
      };
    }

    return status;
  }

  /**
   * Reset provider failure count
   * @param {string} name - Provider name
   */
  function resetProvider(name) {
    if (providers.has(name)) {
      const provider = providers.get(name);
      provider.failureCount = 0;
      provider.available = true;
      logger.info(`LLM provider reset: ${name}`, { name });
    }
  }

  /**
   * Get provider history
   * @param {number} limit - Last N entries (default: 100)
   * @returns {array} Provider history
   */
  function getHistory(limit = 100) {
    return providerHistory.slice(-limit);
  }

  return {
    registerProvider,
    call,
    getStatus,
    resetProvider,
    getHistory,
  };
}

module.exports = {
  createMultiLLMProvider,
};
