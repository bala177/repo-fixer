const fs = require("node:fs");
const path = require("node:path");

/* ================================================================== */
/*  MemoryStore — Persistent JSON-based agent memory                   */
/*                                                                     */
/*  Three memory types:                                                */
/*    strategies.json — what fix strategies worked/failed               */
/*    packages.json   — known package fix patterns                     */
/*    failures.json   — what was tried and failed (avoid repeating)    */
/* ================================================================== */

class MemoryStore {
  /**
   * @param {object} opts
   * @param {string} opts.dir          - directory for memory files
   * @param {number} [opts.maxEntries] - max entries per memory type (default 500)
   * @param {number} [opts.maxRelevant]- max memories to return per query (default 10)
   */
  constructor(opts = {}) {
    this.dir = opts.dir || path.join(process.cwd(), "memory");
    this.maxEntries = opts.maxEntries || 500;
    this.maxRelevant = opts.maxRelevant || 10;

    this._files = {
      strategies: path.join(this.dir, "strategies.json"),
      packages: path.join(this.dir, "packages.json"),
      failures: path.join(this.dir, "failures.json"),
    };

    this._ensureDir();
  }

  /* ---------------------------------------------------------------- */
  /*  Save memories                                                    */
  /* ---------------------------------------------------------------- */

  /**
   * Record a strategy outcome (what was tried and whether it worked).
   *
   * @param {object} entry
   * @param {string} entry.projectPath   - target project path
   * @param {string} entry.strategy      - action name
   * @param {boolean} entry.success      - did score improve?
   * @param {number} entry.scoreBefore
   * @param {number} entry.scoreAfter
   * @param {number} entry.vulnsBefore
   * @param {number} entry.vulnsAfter
   * @param {string} [entry.notes]       - LLM reasoning / learning
   */
  saveStrategy(entry) {
    const record = {
      timestamp: new Date().toISOString(),
      type: "strategy",
      projectPath: entry.projectPath || "unknown",
      strategy: entry.strategy,
      success: entry.success,
      scoreBefore: entry.scoreBefore,
      scoreAfter: entry.scoreAfter,
      vulnsBefore: entry.vulnsBefore,
      vulnsAfter: entry.vulnsAfter,
      notes: entry.notes || "",
      summary: `Strategy "${entry.strategy}" on ${path.basename(entry.projectPath || "")} → ${entry.success ? "success" : "failed"} (score ${entry.scoreBefore}→${entry.scoreAfter})`,
    };
    this._append("strategies", record);
    return record;
  }

  /**
   * Record a known package fix pattern.
   *
   * @param {object} entry
   * @param {string} entry.packageName   - vulnerable package
   * @param {string} entry.vulnerability - CVE or title
   * @param {string} entry.fixAction     - what fixed it ("install pkg@version", "pin override", etc.)
   * @param {boolean} entry.success
   * @param {string} [entry.notes]
   */
  savePackageFix(entry) {
    const record = {
      timestamp: new Date().toISOString(),
      type: "package_fix",
      packageName: entry.packageName,
      vulnerability: entry.vulnerability || "",
      fixAction: entry.fixAction,
      success: entry.success,
      notes: entry.notes || "",
      summary: `${entry.packageName}: "${entry.fixAction}" → ${entry.success ? "fixed" : "failed"} (${entry.vulnerability || "unknown vuln"})`,
    };
    this._append("packages", record);
    return record;
  }

  /**
   * Record a failure for avoidance.
   *
   * @param {object} entry
   * @param {string} entry.projectPath
   * @param {string} entry.strategy
   * @param {string} entry.reason        - why it failed
   * @param {string} [entry.learning]    - LLM's analysis
   */
  saveFailure(entry) {
    const record = {
      timestamp: new Date().toISOString(),
      type: "failure",
      projectPath: entry.projectPath || "unknown",
      strategy: entry.strategy,
      reason: entry.reason,
      learning: entry.learning || "",
      summary: `Failed "${entry.strategy}" on ${path.basename(entry.projectPath || "")}: ${entry.reason}`,
    };
    this._append("failures", record);
    return record;
  }

  /* ---------------------------------------------------------------- */
  /*  Query memories                                                   */
  /* ---------------------------------------------------------------- */

  /**
   * Get relevant memories for a given context.
   * Uses keyword matching (no vector DB needed at this scale).
   *
   * @param {object} query
   * @param {string} [query.projectPath]  - filter by project
   * @param {string[]} [query.packages]   - filter by package names
   * @param {string} [query.strategy]     - filter by strategy name
   * @param {boolean} [query.successOnly] - only return successful memories
   * @returns {Array} - sorted by relevance (most recent first)
   */
  getRelevant(query = {}) {
    const all = [...this._load("strategies"), ...this._load("packages"), ...this._load("failures")];

    if (all.length === 0) return [];

    let results = all;

    // Filter by project path
    if (query.projectPath) {
      const baseName = path.basename(query.projectPath);
      results = results.filter((m) => m.projectPath === query.projectPath || (m.projectPath && path.basename(m.projectPath) === baseName));
      // If no project-specific results, fall back to all
      if (results.length === 0) results = all;
    }

    // Filter by package names
    if (query.packages && query.packages.length > 0) {
      const pkgSet = new Set(query.packages.map((p) => p.toLowerCase()));
      const packageResults = results.filter((m) => (m.packageName && pkgSet.has(m.packageName.toLowerCase())) || (m.summary && query.packages.some((p) => m.summary.toLowerCase().includes(p.toLowerCase()))));
      if (packageResults.length > 0) results = packageResults;
    }

    // Filter by strategy
    if (query.strategy) {
      const stratResults = results.filter((m) => m.strategy === query.strategy);
      if (stratResults.length > 0) results = stratResults;
    }

    // Filter success only
    if (query.successOnly) {
      const successResults = results.filter((m) => m.success === true);
      if (successResults.length > 0) results = successResults;
    }

    // Sort by timestamp descending (most recent first)
    results.sort((a, b) => (b.timestamp || "").localeCompare(a.timestamp || ""));

    return results.slice(0, this.maxRelevant);
  }

  /**
   * Get all memories of a specific type.
   * @param {"strategies"|"packages"|"failures"} type
   * @returns {Array}
   */
  getAll(type) {
    if (!this._files[type]) return [];
    return this._load(type);
  }

  /**
   * Get memory stats.
   * @returns {object}
   */
  getStats() {
    return {
      strategies: this._load("strategies").length,
      packages: this._load("packages").length,
      failures: this._load("failures").length,
      dir: this.dir,
    };
  }

  /**
   * Clear all memories.
   */
  clear() {
    for (const file of Object.values(this._files)) {
      try {
        if (fs.existsSync(file)) fs.unlinkSync(file);
      } catch {
        // ignore
      }
    }
  }

  /**
   * Clear memories of a specific type.
   * @param {"strategies"|"packages"|"failures"} type
   */
  clearType(type) {
    const file = this._files[type];
    if (file && fs.existsSync(file)) {
      try {
        fs.unlinkSync(file);
      } catch {
        // ignore
      }
    }
  }

  /* ---------------------------------------------------------------- */
  /*  Internal helpers                                                 */
  /* ---------------------------------------------------------------- */

  _ensureDir() {
    try {
      fs.mkdirSync(this.dir, { recursive: true });
    } catch {
      // ignore
    }
  }

  _load(type) {
    const file = this._files[type];
    if (!file || !fs.existsSync(file)) return [];
    try {
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }

  _save(type, data) {
    const file = this._files[type];
    if (!file) return;
    this._ensureDir();
    try {
      fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");
    } catch (err) {
      console.error(`Memory save error (${type}):`, err.message);
    }
  }

  _append(type, record) {
    const data = this._load(type);
    data.push(record);

    // Enforce max entries — trim oldest
    while (data.length > this.maxEntries) {
      data.shift();
    }

    this._save(type, data);
  }
}

module.exports = { MemoryStore };
