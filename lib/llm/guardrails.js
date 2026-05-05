/* ================================================================== */
/*  Guardrails — Safety checks for agent tool execution                */
/* ================================================================== */

class Guardrails {
  constructor(opts = {}) {
    // Max tool calls per agent run
    this.maxToolCalls = opts.maxToolCalls || 20;

    // Tools that are always allowed
    this.allowedTools = new Set(opts.allowedTools || ["npm_audit", "npm_fix", "npm_install_package", "read_package_json", "check_npm_registry", "add_override", "save_memory"]);

    // Tools that need extra caution (logged as warnings)
    this.cautionTools = new Set(opts.cautionTools || ["npm_install_package", "add_override"]);

    // Blocked package name patterns (never install/override these)
    this.blockedPackages = opts.blockedPackages || [/^eval$/i, /^child.process$/i];

    // Max packages to install in a single run
    this.maxInstalls = opts.maxInstalls || 10;
    this._installCount = 0;

    // Audit log
    this.log = [];
  }

  /**
   * Check if a tool call is allowed.
   *
   * @param {string} toolName
   * @param {object} params
   * @returns {{allowed: boolean, reason?: string, caution?: boolean}}
   */
  checkToolCall(toolName, params = {}) {
    // Check tool is known
    if (!this.allowedTools.has(toolName)) {
      this._log("blocked", toolName, params, `Unknown tool: ${toolName}`);
      return { allowed: false, reason: `Tool "${toolName}" is not in the allowed list` };
    }

    // Check package names against blocklist
    const pkgName = params.package || params.packageName || "";
    if (pkgName && this._isBlockedPackage(pkgName)) {
      this._log("blocked", toolName, params, `Blocked package: ${pkgName}`);
      return { allowed: false, reason: `Package "${pkgName}" is blocked by guardrails` };
    }

    // Check install budget
    if (toolName === "npm_install_package") {
      this._installCount++;
      if (this._installCount > this.maxInstalls) {
        this._log("blocked", toolName, params, "Install budget exceeded");
        return {
          allowed: false,
          reason: `Max package installs exceeded (${this.maxInstalls} per run)`,
        };
      }
    }

    // Check version sanity for install/override
    if ((toolName === "npm_install_package" || toolName === "add_override") && params.version) {
      if (!this._isValidVersion(params.version)) {
        this._log("blocked", toolName, params, `Invalid version: ${params.version}`);
        return { allowed: false, reason: `Version "${params.version}" looks invalid` };
      }
    }

    // Caution tools — allowed but logged with warning
    const isCaution = this.cautionTools.has(toolName);
    if (isCaution) {
      this._log("caution", toolName, params, "Caution tool — modifies project");
    } else {
      this._log("allowed", toolName, params);
    }

    return { allowed: true, caution: isCaution };
  }

  /**
   * Reset counters (call at start of each agent run).
   */
  reset() {
    this._installCount = 0;
    this.log = [];
  }

  /**
   * Get the guardrail audit log.
   * @returns {Array}
   */
  getLog() {
    return this.log;
  }

  /* ---------------------------------------------------------------- */
  /*  Internal                                                         */
  /* ---------------------------------------------------------------- */

  _isBlockedPackage(name) {
    return this.blockedPackages.some((pattern) => {
      if (pattern instanceof RegExp) return pattern.test(name);
      return name.toLowerCase() === pattern.toLowerCase();
    });
  }

  _isValidVersion(version) {
    // Allow semver, ranges, tags
    // Reject obviously bad values (shell injection attempts, etc.)
    if (typeof version !== "string") return false;
    if (version.length > 100) return false;
    if (/[;&|`$(){}]/.test(version)) return false;
    // Basic semver-ish pattern or range
    return /^[\w.*^~>=<\s|@/-]+$/.test(version);
  }

  _log(status, tool, params, reason) {
    this.log.push({
      timestamp: new Date().toISOString(),
      status,
      tool,
      params: this._sanitizeParams(params),
      reason: reason || null,
    });
  }

  _sanitizeParams(params) {
    // Don't log full file contents, just keys and short values
    const sanitized = {};
    for (const [key, val] of Object.entries(params || {})) {
      if (typeof val === "string" && val.length > 200) {
        sanitized[key] = val.substring(0, 200) + "...";
      } else {
        sanitized[key] = val;
      }
    }
    return sanitized;
  }
}

module.exports = { Guardrails };
