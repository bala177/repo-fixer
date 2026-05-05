/**
 * Abstract LLM Provider interface.
 *
 * All concrete providers (Ollama, OpenAI, Claude, etc.) must extend this class.
 * This abstraction allows hot-swapping the LLM backend without touching the agent logic.
 */

class LLMProvider {
  /**
   * @param {object} opts
   * @param {string} opts.model      - model name (e.g. "llama3.1:8b")
   * @param {number} opts.temperature - 0.0–1.0
   * @param {number} opts.timeout    - request timeout in ms
   */
  constructor(opts = {}) {
    if (new.target === LLMProvider) {
      throw new Error("LLMProvider is abstract — use a concrete implementation like OllamaProvider");
    }
    this.model = opts.model || "llama3.1:8b";
    this.temperature = opts.temperature ?? 0.3;
    this.timeout = opts.timeout || 60000;
  }

  /**
   * Multi-turn chat completion.
   * @param {Array<{role: string, content: string}>} messages
   * @param {object} options
   * @param {string} [options.format]     - "json" for JSON mode
   * @param {boolean} [options.stream]    - stream tokens
   * @param {function} [options.onToken]  - callback for each streamed token
   * @returns {Promise<{content: string, role: string, model: string, totalDuration: number}>}
   */
  async chat(messages, options = {}) {
    throw new Error("chat() not implemented");
  }

  /**
   * Single-prompt text generation.
   * @param {string} prompt
   * @param {object} options
   * @returns {Promise<{content: string, model: string, totalDuration: number}>}
   */
  async generate(prompt, options = {}) {
    throw new Error("generate() not implemented");
  }

  /**
   * Check if the LLM backend is reachable and the model is available.
   * @returns {Promise<{available: boolean, model: string, error?: string}>}
   */
  async isAvailable() {
    throw new Error("isAvailable() not implemented");
  }

  /**
   * List available models on the backend.
   * @returns {Promise<string[]>}
   */
  async listModels() {
    throw new Error("listModels() not implemented");
  }

  /**
   * Get provider metadata.
   * @returns {{name: string, type: string, model: string, endpoint: string}}
   */
  getInfo() {
    throw new Error("getInfo() not implemented");
  }
}

module.exports = { LLMProvider };
