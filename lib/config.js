const path = require("node:path");
const fs = require("node:fs");

/* ================================================================== */
/*  Centralized Configuration                                          */
/* ================================================================== */

/**
 * Load configuration from environment variables, .env file, or defaults.
 * Priority: env vars > .env file > defaults
 */
function loadConfig(overrides = {}) {
  // Attempt to read .env file (no external dependency needed)
  const envPath = path.join(process.cwd(), ".env");
  const envVars = {};
  if (fs.existsSync(envPath)) {
    try {
      const content = fs.readFileSync(envPath, "utf8");
      for (const line of content.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIdx = trimmed.indexOf("=");
        if (eqIdx === -1) continue;
        const key = trimmed.substring(0, eqIdx).trim();
        let value = trimmed.substring(eqIdx + 1).trim();
        // Strip surrounding quotes
        if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
          value = value.slice(1, -1);
        }
        envVars[key] = value;
      }
    } catch {
      // Ignore .env read errors
    }
  }

  function get(key, defaultValue) {
    return overrides[key] ?? process.env[key] ?? envVars[key] ?? defaultValue;
  }

  return {
    /* --- LLM -------------------------------------------------------- */
    llm: {
      provider: get("LLM_PROVIDER", "ollama"), // ollama | none
      enabled: get("LLM_ENABLED", "true") === "true",
      fallback: get("LLM_FALLBACK", "rules"), // rules | error

      /* Ollama */
      ollama: {
        baseUrl: get("OLLAMA_URL", "http://localhost:11434"),
        model: get("OLLAMA_MODEL", "llama3.1:8b"),
        temperature: parseFloat(get("OLLAMA_TEMPERATURE", "0.3")),
        timeout: parseInt(get("OLLAMA_TIMEOUT", "120000"), 10),
        numCtx: parseInt(get("OLLAMA_NUM_CTX", "4096"), 10),
      },
    },

    /* --- Agent ------------------------------------------------------ */
    agent: {
      maxIterations: parseInt(get("AGENT_MAX_ITERATIONS", "5"), 10),
      maxToolCalls: parseInt(get("AGENT_MAX_TOOL_CALLS", "20"), 10),
      defaultTargetGrade: get("AGENT_TARGET_GRADE", "B"),
      allowForce: get("AGENT_ALLOW_FORCE", "true") === "true",
      gitSafety: get("AGENT_GIT_SAFETY", "true") === "true",
      enableMemory: get("AGENT_ENABLE_MEMORY", "true") === "true",
      enableToolUse: get("AGENT_ENABLE_TOOL_USE", "true") === "true",
      streamThoughts: get("AGENT_STREAM_THOUGHTS", "true") === "true",
    },

    /* --- Memory ----------------------------------------------------- */
    memory: {
      dir: get("MEMORY_DIR", path.join(process.cwd(), "memory")),
      maxEntries: parseInt(get("MEMORY_MAX_ENTRIES", "500"), 10),
      maxRelevant: parseInt(get("MEMORY_MAX_RELEVANT", "10"), 10),
    },

    /* --- Server ----------------------------------------------------- */
    server: {
      port: parseInt(get("PORT", "3500"), 10),
    },
  };
}

/**
 * Create an LLM provider instance based on config.
 * Returns null if LLM is disabled.
 *
 * @param {object} config - result from loadConfig()
 * @returns {import('./llm/provider').LLMProvider|null}
 */
function createLLMProvider(config) {
  if (!config.llm.enabled || config.llm.provider === "none") {
    return null;
  }

  if (config.llm.provider === "ollama") {
    const { OllamaProvider } = require("./llm/ollama");
    return new OllamaProvider({
      baseUrl: config.llm.ollama.baseUrl,
      model: config.llm.ollama.model,
      temperature: config.llm.ollama.temperature,
      timeout: config.llm.ollama.timeout,
      numCtx: config.llm.ollama.numCtx,
    });
  }

  // Future: add OpenAI, Claude providers here
  console.warn(`Unknown LLM provider: ${config.llm.provider}, disabling LLM`);
  return null;
}

module.exports = { loadConfig, createLLMProvider };
