const http = require("node:http");
const https = require("node:https");
const { LLMProvider } = require("./provider");

/* ================================================================== */
/*  OllamaProvider — Local LLM via Ollama REST API                     */
/*  API docs: https://github.com/ollama/ollama/blob/main/docs/api.md  */
/* ================================================================== */

class OllamaProvider extends LLMProvider {
  /**
   * @param {object} opts
   * @param {string} [opts.baseUrl]     - Ollama server URL (default: http://localhost:11434)
   * @param {string} [opts.model]       - model name (default: llama3.1:8b)
   * @param {number} [opts.temperature] - 0.0–1.0 (default: 0.3)
   * @param {number} [opts.timeout]     - request timeout in ms (default: 120000)
   * @param {number} [opts.numCtx]      - context window size (default: 4096)
   */
  constructor(opts = {}) {
    super(opts);
    this.baseUrl = (opts.baseUrl || "http://localhost:11434").replace(/\/+$/, "");
    this.numCtx = opts.numCtx || 4096;
    this.timeout = opts.timeout || 120000;

    const url = new URL(this.baseUrl);
    this._protocol = url.protocol === "https:" ? https : http;
    this._hostname = url.hostname;
    this._port = url.port || (url.protocol === "https:" ? 443 : 11434);
    this._basePath = url.pathname.replace(/\/+$/, "");
  }

  /* ---------------------------------------------------------------- */
  /*  Public API                                                       */
  /* ---------------------------------------------------------------- */

  /**
   * Multi-turn chat.
   * @param {Array<{role:string, content:string}>} messages
   * @param {object} options
   * @param {string}   [options.format]    - "json" for structured JSON output
   * @param {boolean}  [options.stream]    - stream tokens (default: false)
   * @param {function} [options.onToken]   - callback(token: string) for streaming
   * @param {function} [options.onThought] - callback(fullText: string) for thought updates
   * @returns {Promise<{content: string, role: string, model: string, totalDuration: number}>}
   */
  async chat(messages, options = {}) {
    const body = {
      model: this.model,
      messages,
      stream: !!options.stream,
      options: {
        temperature: this.temperature,
        num_ctx: this.numCtx,
      },
    };

    if (options.format === "json") {
      body.format = "json";
    }

    if (options.stream) {
      return this._streamRequest("/api/chat", body, options);
    }

    const result = await this._request("/api/chat", body);
    return {
      content: result.message?.content || "",
      role: result.message?.role || "assistant",
      model: result.model || this.model,
      totalDuration: result.total_duration || 0,
      evalCount: result.eval_count || 0,
      promptEvalCount: result.prompt_eval_count || 0,
    };
  }

  /**
   * Single-prompt generation.
   * @param {string} prompt
   * @param {object} options
   * @returns {Promise<{content: string, model: string, totalDuration: number}>}
   */
  async generate(prompt, options = {}) {
    const body = {
      model: this.model,
      prompt,
      stream: false,
      options: {
        temperature: this.temperature,
        num_ctx: this.numCtx,
      },
    };

    if (options.format === "json") {
      body.format = "json";
    }

    const result = await this._request("/api/generate", body);
    return {
      content: result.response || "",
      model: result.model || this.model,
      totalDuration: result.total_duration || 0,
      evalCount: result.eval_count || 0,
    };
  }

  /**
   * Check if Ollama is running and the model is available.
   * @returns {Promise<{available: boolean, model: string, error?: string, models?: string[]}>}
   */
  async isAvailable() {
    try {
      const result = await this._request("/api/tags", null, "GET");
      const models = (result.models || []).map((m) => m.name || m.model);
      const modelBase = this.model.split(":")[0];
      const hasModel = models.some((m) => m === this.model || m.startsWith(modelBase));

      return {
        available: hasModel,
        model: this.model,
        models,
        error: hasModel ? undefined : `Model "${this.model}" not found. Available: ${models.join(", ") || "none"}. Run: ollama pull ${this.model}`,
      };
    } catch (err) {
      return {
        available: false,
        model: this.model,
        error: `Ollama not reachable at ${this.baseUrl}: ${err.message}. Is Ollama running?`,
      };
    }
  }

  /**
   * List available models.
   * @returns {Promise<string[]>}
   */
  async listModels() {
    try {
      const result = await this._request("/api/tags", null, "GET");
      return (result.models || []).map((m) => m.name || m.model);
    } catch {
      return [];
    }
  }

  /**
   * Provider metadata.
   */
  getInfo() {
    return {
      name: "Ollama",
      type: "local",
      model: this.model,
      endpoint: this.baseUrl,
      numCtx: this.numCtx,
      temperature: this.temperature,
    };
  }

  /* ---------------------------------------------------------------- */
  /*  HTTP helpers                                                     */
  /* ---------------------------------------------------------------- */

  /**
   * Make a JSON request to Ollama.
   * @param {string} path
   * @param {object|null} body
   * @param {string} method
   * @returns {Promise<object>}
   */
  _request(path, body = null, method = "POST") {
    return new Promise((resolve, reject) => {
      const payload = body ? JSON.stringify(body) : null;

      const opts = {
        hostname: this._hostname,
        port: this._port,
        path: this._basePath + path,
        method,
        headers: {
          "Content-Type": "application/json",
          ...(payload ? { "Content-Length": Buffer.byteLength(payload) } : {}),
        },
        timeout: this.timeout,
      };

      const req = this._protocol.request(opts, (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          data += chunk;
        });
        res.on("end", () => {
          try {
            const parsed = JSON.parse(data);
            if (res.statusCode >= 400) {
              reject(new Error(parsed.error || `HTTP ${res.statusCode}`));
            } else {
              resolve(parsed);
            }
          } catch (e) {
            reject(new Error(`Failed to parse Ollama response: ${e.message}`));
          }
        });
      });

      req.on("error", (err) => reject(err));
      req.on("timeout", () => {
        req.destroy();
        reject(new Error(`Ollama request timed out after ${this.timeout}ms`));
      });

      if (payload) req.write(payload);
      req.end();
    });
  }

  /**
   * Streaming request — reads NDJSON lines and fires callbacks.
   * @param {string} path
   * @param {object} body
   * @param {object} options
   * @returns {Promise<{content: string, role: string, model: string, totalDuration: number}>}
   */
  _streamRequest(path, body, options = {}) {
    return new Promise((resolve, reject) => {
      const payload = JSON.stringify(body);

      const opts = {
        hostname: this._hostname,
        port: this._port,
        path: this._basePath + path,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
        },
        timeout: this.timeout,
      };

      let fullContent = "";
      let lastModel = this.model;
      let totalDuration = 0;

      const req = this._protocol.request(opts, (res) => {
        let buffer = "";
        res.setEncoding("utf8");

        res.on("data", (chunk) => {
          buffer += chunk;
          const lines = buffer.split("\n");
          buffer = lines.pop() || ""; // keep incomplete line in buffer

          for (const line of lines) {
            if (!line.trim()) continue;
            try {
              const json = JSON.parse(line);

              if (json.message?.content) {
                const token = json.message.content;
                fullContent += token;

                if (options.onToken) {
                  options.onToken(token);
                }
                if (options.onThought) {
                  options.onThought(fullContent);
                }
              }

              if (json.done) {
                lastModel = json.model || lastModel;
                totalDuration = json.total_duration || 0;
              }
            } catch {
              // Skip malformed lines
            }
          }
        });

        res.on("end", () => {
          // Process remaining buffer
          if (buffer.trim()) {
            try {
              const json = JSON.parse(buffer);
              if (json.message?.content) {
                fullContent += json.message.content;
              }
              if (json.done) {
                totalDuration = json.total_duration || totalDuration;
              }
            } catch {
              // ignore
            }
          }

          resolve({
            content: fullContent,
            role: "assistant",
            model: lastModel,
            totalDuration,
          });
        });
      });

      req.on("error", (err) => reject(err));
      req.on("timeout", () => {
        req.destroy();
        reject(new Error(`Ollama streaming request timed out after ${this.timeout}ms`));
      });

      req.write(payload);
      req.end();
    });
  }
}

module.exports = { OllamaProvider };
