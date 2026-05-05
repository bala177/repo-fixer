const { spawnSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

/* ================================================================== */
/*  Tool Registry — Dynamic tools the LLM agent can call               */
/* ================================================================== */

/**
 * Build the full set of tools available to the agent.
 *
 * @param {object} opts
 * @param {import('../scanner').Scanner} opts.scanner - scanner instance
 * @param {import('./memory').MemoryStore} opts.memory - memory store
 * @param {import('./guardrails').Guardrails} opts.guardrails - safety guardrails
 * @returns {ToolRegistry}
 */
class ToolRegistry {
  constructor(opts = {}) {
    this.scanner = opts.scanner;
    this.memory = opts.memory;
    this.guardrails = opts.guardrails;
    this.maxToolCalls = opts.maxToolCalls || 20;
    this._callCount = 0;

    this.tools = this._buildTools();
  }

  /**
   * Get tool definitions (for LLM prompt injection).
   * @returns {Array<{name: string, description: string, parameters: object}>}
   */
  getDefinitions() {
    return this.tools.map((t) => ({
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    }));
  }

  /**
   * Get list of valid tool names.
   * @returns {string[]}
   */
  getToolNames() {
    return this.tools.map((t) => t.name);
  }

  /**
   * Execute a tool by name.
   *
   * @param {string} toolName
   * @param {object} params
   * @param {string} targetPath - the project being fixed
   * @returns {Promise<{success: boolean, result: any, summary: string, error?: string}>}
   */
  async execute(toolName, params = {}, targetPath = "") {
    // Budget check
    this._callCount++;
    if (this._callCount > this.maxToolCalls) {
      return {
        success: false,
        result: null,
        summary: `Tool call budget exhausted (${this.maxToolCalls} max)`,
        error: "max_tool_calls_exceeded",
      };
    }

    const tool = this.tools.find((t) => t.name === toolName);
    if (!tool) {
      return {
        success: false,
        result: null,
        summary: `Unknown tool: ${toolName}`,
        error: "unknown_tool",
      };
    }

    // Guardrails check
    if (this.guardrails) {
      const check = this.guardrails.checkToolCall(toolName, params);
      if (!check.allowed) {
        return {
          success: false,
          result: null,
          summary: `Tool blocked by guardrails: ${check.reason}`,
          error: "guardrail_blocked",
        };
      }
    }

    try {
      const result = await tool.handler(params, targetPath);
      return {
        success: true,
        result,
        summary: typeof result === "string" ? result : JSON.stringify(result).substring(0, 500),
      };
    } catch (err) {
      return {
        success: false,
        result: null,
        summary: `Tool "${toolName}" failed: ${err.message}`,
        error: err.message,
      };
    }
  }

  /**
   * Reset the call counter (call at start of each agent run).
   */
  resetCallCount() {
    this._callCount = 0;
  }

  /* ---------------------------------------------------------------- */
  /*  Tool definitions                                                 */
  /* ---------------------------------------------------------------- */

  _buildTools() {
    const scanner = this.scanner;
    const memory = this.memory;

    return [
      {
        name: "npm_audit",
        description: "Run npm audit to scan for vulnerabilities. Returns the full audit report with scores and vulnerability details.",
        parameters: {
          targetPath: { type: "string", description: "Path to the npm project directory" },
        },
        handler: (params, defaultPath) => {
          const target = params.targetPath || defaultPath;
          if (!target) throw new Error("targetPath required");
          const report = scanner.scan(path.resolve(target));
          return {
            score: report.score,
            summary: report.audit.summary,
            vulnCount: report.audit.vulnerabilities?.length || 0,
            topVulns: (report.audit.vulnerabilities || []).slice(0, 10).map((v) => ({
              name: v.name,
              severity: v.severity,
              title: v.title,
              fixAvailable: v.fixAvailable?.available || false,
            })),
          };
        },
      },

      {
        name: "npm_fix",
        description: "Run npm audit fix to auto-fix vulnerabilities. Use force=true for breaking changes.",
        parameters: {
          targetPath: { type: "string", description: "Path to the npm project directory" },
          force: { type: "boolean", description: "Use --force for breaking changes (default: false)" },
        },
        handler: (params, defaultPath) => {
          const target = params.targetPath || defaultPath;
          if (!target) throw new Error("targetPath required");
          const result = scanner.fix(path.resolve(target), params.force || false);
          return {
            success: result.success,
            exitCode: result.exitCode,
            output: (result.output || "").substring(0, 500),
          };
        },
      },

      {
        name: "npm_install_package",
        description: "Install a specific package at a specific version. Use for targeted fixes when npm audit fix doesn't resolve a vulnerability.",
        parameters: {
          targetPath: { type: "string", description: "Path to the npm project directory" },
          package: { type: "string", description: "Package name (e.g., 'lodash')" },
          version: { type: "string", description: "Version to install (e.g., '4.17.21')" },
        },
        handler: (params, defaultPath) => {
          const target = params.targetPath || defaultPath;
          if (!target) throw new Error("targetPath required");
          if (!params.package) throw new Error("package name required");
          const pkg = params.version ? `${params.package}@${params.version}` : params.package;

          const result = spawnSync("npm", ["install", pkg], {
            cwd: path.resolve(target),
            encoding: "utf8",
            timeout: 120000,
          });

          return {
            success: result.status === 0,
            exitCode: result.status,
            package: pkg,
            output: (result.stdout || "").substring(0, 300),
            stderr: (result.stderr || "").substring(0, 300),
          };
        },
      },

      {
        name: "read_package_json",
        description: "Read the project's package.json to understand dependencies, scripts, and configuration.",
        parameters: {
          targetPath: { type: "string", description: "Path to the npm project directory" },
        },
        handler: (params, defaultPath) => {
          const target = params.targetPath || defaultPath;
          if (!target) throw new Error("targetPath required");
          const pkgPath = path.join(path.resolve(target), "package.json");
          if (!fs.existsSync(pkgPath)) throw new Error("No package.json found");
          const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
          return {
            name: pkg.name,
            version: pkg.version,
            dependencies: pkg.dependencies || {},
            devDependencies: pkg.devDependencies || {},
            overrides: pkg.overrides || {},
            engines: pkg.engines || {},
          };
        },
      },

      {
        name: "check_npm_registry",
        description: "Check the latest available versions of a package on the npm registry.",
        parameters: {
          packageName: { type: "string", description: "Package name to look up (e.g., 'express')" },
        },
        handler: (params) => {
          if (!params.packageName) throw new Error("packageName required");
          const result = spawnSync("npm", ["view", params.packageName, "version", "dist-tags", "--json"], {
            encoding: "utf8",
            timeout: 30000,
          });
          if (result.error) throw new Error(result.error.message);
          try {
            const data = JSON.parse(result.stdout || "{}");
            return data;
          } catch {
            return { raw: (result.stdout || "").trim() };
          }
        },
      },

      {
        name: "add_override",
        description: "Add an override entry in package.json to pin a transitive dependency to a specific version. This forces all nested dependencies to use the pinned version.",
        parameters: {
          targetPath: { type: "string", description: "Path to the npm project directory" },
          package: { type: "string", description: "Package name to override" },
          version: { type: "string", description: "Version to pin to (e.g., '>=4.17.21')" },
        },
        handler: (params, defaultPath) => {
          const target = params.targetPath || defaultPath;
          if (!target) throw new Error("targetPath required");
          if (!params.package || !params.version) throw new Error("package and version required");

          const pkgPath = path.join(path.resolve(target), "package.json");
          if (!fs.existsSync(pkgPath)) throw new Error("No package.json found");

          const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
          if (!pkg.overrides) pkg.overrides = {};
          pkg.overrides[params.package] = params.version;
          fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n", "utf8");

          // Run npm install to apply the override
          const installResult = spawnSync("npm", ["install"], {
            cwd: path.resolve(target),
            encoding: "utf8",
            timeout: 120000,
          });

          return {
            success: installResult.status === 0,
            package: params.package,
            version: params.version,
            message: `Added override: ${params.package} → ${params.version}`,
          };
        },
      },

      {
        name: "save_memory",
        description: "Save a learning or observation for future agent runs. Use this to remember what worked or failed.",
        parameters: {
          type: { type: "string", description: "'strategy' | 'package_fix' | 'failure'" },
          data: { type: "object", description: "The data to save (see memory store schema)" },
        },
        handler: (params) => {
          if (!memory) return { saved: false, reason: "Memory not enabled" };
          if (!params.type || !params.data) throw new Error("type and data required");

          switch (params.type) {
            case "strategy":
              memory.saveStrategy(params.data);
              break;
            case "package_fix":
              memory.savePackageFix(params.data);
              break;
            case "failure":
              memory.saveFailure(params.data);
              break;
            default:
              throw new Error(`Unknown memory type: ${params.type}`);
          }

          return { saved: true, type: params.type };
        },
      },
    ];
  }
}

module.exports = { ToolRegistry };
