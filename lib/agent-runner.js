const { EventEmitter } = require("node:events");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const { Scanner } = require("./scanner");
const { MemoryStore } = require("./llm/memory");
const { ToolRegistry } = require("./llm/tools");
const { Guardrails } = require("./llm/guardrails");
const { SYSTEM_PROMPT, buildStrategyPrompt, buildFailureAnalysisPrompt, buildToolCallPrompt, buildRunSummaryPrompt } = require("./llm/prompts");
const { parseStrategyResponse, parseFailureAnalysisResponse, parseToolCallResponse, parseRunSummaryResponse } = require("./llm/parser");

/* ================================================================== */
/*  AgentRunner — AI-Powered ReAct Agent                               */
/*                                                                     */
/*  Full autonomous loop:                                              */
/*    OBSERVE → THINK (LLM) → ACT (Tools) → EVALUATE → LEARN          */
/*                                                                     */
/*  Falls back to rule-based logic when LLM is unavailable.            */
/* ================================================================== */

const GRADE_SCORES = { A: 90, B: 75, C: 60, D: 40, F: 0 };

class AgentRunner extends EventEmitter {
  /**
   * @param {object} opts
   * @param {string}  opts.targetPath     - absolute path to npm project
   * @param {string}  opts.reportsDir     - path to reports folder
   * @param {string}  opts.targetGrade    - "A" | "B" | "C" | "D" (stop when reached)
   * @param {boolean} opts.allowForce     - allow npm audit fix --force
   * @param {number}  opts.maxIterations  - safety cap (1-10, default 5)
   * @param {boolean} opts.gitSafety      - create git stash before fixes
   * @param {import('./llm/provider').LLMProvider} opts.llm - LLM provider instance (or null)
   * @param {object}  opts.memoryConfig   - memory store config
   * @param {boolean} opts.enableMemory   - enable memory (default true)
   * @param {boolean} opts.enableToolUse  - enable LLM tool selection (default true)
   * @param {boolean} opts.streamThoughts - stream LLM thoughts via SSE (default true)
   * @param {number}  opts.maxToolCalls   - max tool calls per run (default 20)
   * @param {string}  opts.llmFallback    - "rules" or "error" when LLM unavailable
   */
  constructor(opts) {
    super();
    this.targetPath = path.resolve(opts.targetPath);
    this.reportsDir = opts.reportsDir;
    this.targetGrade = opts.targetGrade || "B";
    this.targetScore = GRADE_SCORES[this.targetGrade] || 75;
    this.allowForce = opts.allowForce !== false;
    this.maxIterations = Math.min(Math.max(opts.maxIterations || 5, 1), 10);
    this.gitSafety = opts.gitSafety !== false;
    this.llmFallback = opts.llmFallback || "rules";
    this.streamThoughts = opts.streamThoughts !== false;
    this.enableToolUse = opts.enableToolUse !== false;
    this.enableMemory = opts.enableMemory !== false;

    // Core components
    this.scanner = new Scanner();
    this.llm = opts.llm || null;

    // Memory
    this.memory = this.enableMemory ? new MemoryStore(opts.memoryConfig || {}) : null;

    // Guardrails
    this.guardrails = new Guardrails({
      maxToolCalls: opts.maxToolCalls || 20,
    });

    // Tool registry
    this.tools = new ToolRegistry({
      scanner: this.scanner,
      memory: this.memory,
      guardrails: this.guardrails,
      maxToolCalls: opts.maxToolCalls || 20,
    });

    // Run state
    this.runId = this._genId();
    this.status = "idle"; // idle | running | paused | completed | failed | stopped
    this.mode = "unknown"; // ai | rules — set at start
    this.iterations = [];
    this.thoughts = []; // all LLM reasoning traces
    this.startTime = null;
    this.endTime = null;
    this._pauseResolve = null;
    this._stopped = false;
    this._llmAvailable = false;
  }

  /* ---------------------------------------------------------------- */
  /*  Public API                                                       */
  /* ---------------------------------------------------------------- */

  /** Start the autonomous loop (async). */
  async start() {
    if (this.status === "running") return;
    this.status = "running";
    this.startTime = Date.now();
    this._stopped = false;

    // Check LLM availability
    await this._checkLLM();

    this._emit("run:start", {
      runId: this.runId,
      targetPath: this.targetPath,
      targetGrade: this.targetGrade,
      targetScore: this.targetScore,
      allowForce: this.allowForce,
      maxIterations: this.maxIterations,
      gitSafety: this.gitSafety,
      mode: this.mode,
      llmAvailable: this._llmAvailable,
      llmInfo: this.llm ? this.llm.getInfo() : null,
      memoryStats: this.memory ? this.memory.getStats() : null,
    });

    try {
      // Git safety
      if (this.gitSafety) {
        await this._gitSafety();
      }

      // Reset guardrails and tool counters
      this.guardrails.reset();
      this.tools.resetCallCount();

      // === THE REACT LOOP ===
      for (let i = 0; i < this.maxIterations; i++) {
        if (this._stopped) break;

        // Check pause
        if (this.status === "paused") {
          this._emit("run:paused", { iteration: i + 1 });
          await new Promise((resolve) => {
            this._pauseResolve = resolve;
          });
          if (this._stopped) break;
          this._emit("run:resumed", { iteration: i + 1 });
        }

        const iteration = await this._runIteration(i + 1);
        this.iterations.push(iteration);

        // Check stop conditions
        if (iteration.result === "target_reached") {
          this._emit("run:target_reached", {
            iteration: i + 1,
            score: iteration.afterScore,
            reportId: iteration.report?.id || null,
          });
          break;
        }

        if (iteration.result === "no_fixable") {
          this._emit("run:no_fixable", {
            iteration: i + 1,
            score: iteration.afterScore,
            totalVulns: iteration.afterVulns,
            maxIterations: this.maxIterations,
            allowForce: this.allowForce,
            reportId: iteration.report?.id || null,
          });
          break;
        }

        if (iteration.result === "no_improvement") {
          // In AI mode, ask LLM to analyze the failure before giving up
          if (this.mode === "ai" && i < this.maxIterations - 1) {
            const shouldContinue = await this._analyzeFailure(iteration);
            if (!shouldContinue) {
              this._emit("run:no_improvement", {
                iteration: i + 1,
                score: iteration.afterScore,
                maxIterations: this.maxIterations,
                allowForce: this.allowForce,
                reportId: iteration.report?.id || null,
              });
              break;
            }
            // LLM suggests continuing — loop proceeds to next iteration
          } else {
            this._emit("run:no_improvement", {
              iteration: i + 1,
              score: iteration.afterScore,
              maxIterations: this.maxIterations,
              allowForce: this.allowForce,
              reportId: iteration.report?.id || null,
            });
            break;
          }
        }

        if (iteration.result === "error") {
          break;
        }
      }

      this.status = this._stopped ? "stopped" : "completed";
      this.endTime = Date.now();

      const summary = this._buildSummary();

      // Generate AI summary if available
      if (this.mode === "ai" && this._llmAvailable) {
        await this._generateAISummary(summary);
      }

      this._emit("run:complete", summary);
      return summary;
    } catch (err) {
      this.status = "failed";
      this.endTime = Date.now();
      this._emit("run:error", { error: err.message });
      throw err;
    }
  }

  /** Pause the agent (it will pause before the next iteration). */
  pause() {
    if (this.status === "running") {
      this.status = "paused";
    }
  }

  /** Resume a paused agent. */
  resume() {
    if (this.status === "paused" && this._pauseResolve) {
      this.status = "running";
      this._pauseResolve();
      this._pauseResolve = null;
    }
  }

  /** Stop the agent completely. */
  stop() {
    this._stopped = true;
    if (this.status === "paused" && this._pauseResolve) {
      this._pauseResolve();
      this._pauseResolve = null;
    }
    this.status = "stopped";
    this._emit("run:stopped", {});
  }

  /** Get current state snapshot. */
  getState() {
    return {
      runId: this.runId,
      status: this.status,
      mode: this.mode,
      targetPath: this.targetPath,
      targetGrade: this.targetGrade,
      targetScore: this.targetScore,
      allowForce: this.allowForce,
      maxIterations: this.maxIterations,
      gitSafety: this.gitSafety,
      llmAvailable: this._llmAvailable,
      llmInfo: this.llm ? this.llm.getInfo() : null,
      memoryStats: this.memory ? this.memory.getStats() : null,
      iterations: this.iterations,
      thoughts: this.thoughts,
      elapsed: this.startTime ? Date.now() - this.startTime : 0,
      guardrailLog: this.guardrails.getLog(),
    };
  }

  /* ---------------------------------------------------------------- */
  /*  LLM Availability Check                                           */
  /* ---------------------------------------------------------------- */

  async _checkLLM() {
    if (!this.llm) {
      this.mode = "rules";
      this._llmAvailable = false;
      this._emit("llm:status", {
        available: false,
        mode: "rules",
        reason: "No LLM provider configured",
      });
      return;
    }

    try {
      const check = await this.llm.isAvailable();
      this._llmAvailable = check.available;

      if (check.available) {
        this.mode = "ai";
        this._emit("llm:status", {
          available: true,
          mode: "ai",
          model: check.model,
          info: this.llm.getInfo(),
        });
      } else {
        this.mode = this.llmFallback === "rules" ? "rules" : "failed";
        this._emit("llm:status", {
          available: false,
          mode: this.mode,
          error: check.error,
          fallback: this.llmFallback,
        });

        if (this.llmFallback === "error") {
          throw new Error(`LLM not available: ${check.error}`);
        }
      }
    } catch (err) {
      this._llmAvailable = false;
      this.mode = this.llmFallback === "rules" ? "rules" : "failed";
      this._emit("llm:status", {
        available: false,
        mode: this.mode,
        error: err.message,
      });

      if (this.llmFallback === "error") throw err;
    }
  }

  /* ---------------------------------------------------------------- */
  /*  The core iteration — OBSERVE → THINK → ACT → EVALUATE → LEARN   */
  /* ---------------------------------------------------------------- */

  async _runIteration(num) {
    const iter = {
      number: num,
      startTime: Date.now(),
      steps: [],
      strategy: null,
      thinking: null,
      toolCalls: [],
      beforeScore: null,
      afterScore: null,
      beforeVulns: null,
      afterVulns: null,
      fixResult: null,
      report: null,
      result: null,
    };

    this._emit("iter:start", { iteration: num, mode: this.mode });

    // ── Step 1: OBSERVE — Scan the project ──────────────────────────
    this._emit("iter:scan:start", { iteration: num });
    let report;
    try {
      report = this.scanner.scan(this.targetPath);
      this.scanner.saveReport(report, this.reportsDir);
    } catch (err) {
      this._emit("iter:scan:error", { iteration: num, error: err.message });
      iter.result = "error";
      iter.steps.push({ step: "observe", status: "error", error: err.message });
      return iter;
    }

    iter.beforeScore = report.score.value;
    iter.beforeVulns = report.score.totalVulns;
    iter.steps.push({
      step: "observe",
      status: "done",
      score: report.score.value,
      grade: report.score.grade,
      vulns: report.score.totalVulns,
      fixable: report.score.fixableCount,
    });
    this._emit("iter:scan:done", {
      iteration: num,
      score: report.score.value,
      grade: report.score.grade,
      vulns: report.score.totalVulns,
      fixable: report.score.fixableCount,
      reportId: report.id,
    });

    // ── Step 2: CHECK — Is target already met? ──────────────────────
    if (report.score.value >= this.targetScore) {
      iter.afterScore = report.score.value;
      iter.afterVulns = report.score.totalVulns;
      iter.report = { id: report.id, score: report.score };
      iter.result = "target_reached";
      iter.steps.push({ step: "check", status: "done", decision: "target_reached" });
      this._emit("iter:analyze:done", { iteration: num, decision: "target_reached" });
      return iter;
    }

    // ── Step 3: THINK — LLM reasons about the best strategy ────────
    this._emit("iter:think:start", { iteration: num });
    let strategy;

    if (this.mode === "ai") {
      strategy = await this._llmThink(report, num);
    } else {
      strategy = this._ruleBasedDecide(report);
    }

    iter.strategy = strategy;
    iter.thinking = strategy.thinking || null;
    iter.steps.push({
      step: "think",
      status: "done",
      action: strategy.action,
      reason: strategy.reason,
      thinking: strategy.thinking || null,
      confidence: strategy.confidence,
      risk: strategy.risk_assessment,
      mode: this.mode,
    });
    this._emit("iter:think:done", {
      iteration: num,
      action: strategy.action,
      reason: strategy.reason,
      thinking: strategy.thinking || null,
      confidence: strategy.confidence,
      risk: strategy.risk_assessment,
      priority_packages: strategy.priority_packages,
      mode: this.mode,
    });

    if (strategy.action === "skip" || strategy.action === "manual_review") {
      iter.afterScore = report.score.value;
      iter.afterVulns = report.score.totalVulns;
      iter.report = { id: report.id, score: report.score };
      iter.result = "no_fixable";
      return iter;
    }

    // ── Step 4: ACT — Execute the chosen strategy ───────────────────
    this._emit("iter:act:start", { iteration: num, action: strategy.action });

    let fixResult;
    if (this.mode === "ai" && this.enableToolUse && strategy.action === "targeted_fix") {
      // AI mode: use LLM tool calling for targeted fixes
      fixResult = await this._llmToolLoop(report, strategy, num);
      iter.toolCalls = fixResult.toolCalls || [];
    } else if (strategy.action === "pin_override" && strategy.priority_packages?.length > 0) {
      // Pin override — execute via tools
      fixResult = await this._executePinOverride(strategy);
      iter.toolCalls = fixResult.toolCalls || [];
    } else {
      // Standard fix: npm audit fix [--force]
      const isForce = strategy.action === "force_fix";
      fixResult = this._executeStandardFix(isForce, num);
    }

    iter.fixResult = { success: fixResult.success, exitCode: fixResult.exitCode };
    iter.steps.push({
      step: "act",
      status: "done",
      action: strategy.action,
      force: strategy.action === "force_fix",
      exitCode: fixResult.exitCode,
      toolCalls: (fixResult.toolCalls || []).length,
    });
    this._emit("iter:act:done", {
      iteration: num,
      action: strategy.action,
      force: strategy.action === "force_fix",
      exitCode: fixResult.exitCode,
      toolCallCount: (fixResult.toolCalls || []).length,
    });

    // ── Step 5: EVALUATE — Re-scan to verify improvement ────────────
    this._emit("iter:verify:start", { iteration: num });
    let verifyReport;
    try {
      verifyReport = this.scanner.scan(this.targetPath);
      this.scanner.saveReport(verifyReport, this.reportsDir);
    } catch (err) {
      this._emit("iter:verify:error", { iteration: num, error: err.message });
      iter.result = "error";
      iter.steps.push({ step: "evaluate", status: "error", error: err.message });
      return iter;
    }

    iter.afterScore = verifyReport.score.value;
    iter.afterVulns = verifyReport.score.totalVulns;
    iter.report = { id: verifyReport.id, score: verifyReport.score };

    const improved = verifyReport.score.value > report.score.value;
    iter.steps.push({
      step: "evaluate",
      status: "done",
      score: verifyReport.score.value,
      grade: verifyReport.score.grade,
      vulns: verifyReport.score.totalVulns,
      improved,
      scoreDelta: verifyReport.score.value - report.score.value,
      vulnsDelta: report.score.totalVulns - verifyReport.score.totalVulns,
    });

    this._emit("iter:verify:done", {
      iteration: num,
      beforeScore: report.score.value,
      afterScore: verifyReport.score.value,
      afterGrade: verifyReport.score.grade,
      beforeVulns: report.score.totalVulns,
      afterVulns: verifyReport.score.totalVulns,
      improved,
      reportId: verifyReport.id,
    });

    // ── Step 6: LEARN — Save to memory ──────────────────────────────
    if (this.memory) {
      this._learn(iter, report, verifyReport);
    }

    // Determine iteration result
    if (verifyReport.score.value >= this.targetScore) {
      iter.result = "target_reached";
    } else if (verifyReport.score.value <= report.score.value && verifyReport.score.totalVulns >= report.score.totalVulns) {
      iter.result = "no_improvement";
    } else {
      iter.result = "fixed";
    }

    iter.endTime = Date.now();
    return iter;
  }

  /* ---------------------------------------------------------------- */
  /*  THINK — LLM-powered strategy decision                           */
  /* ---------------------------------------------------------------- */

  async _llmThink(report, iterNum) {
    // Retrieve relevant memories
    const vulnPackages = (report.audit?.vulnerabilities || []).map((v) => v.name);
    const memories = this.memory
      ? this.memory.getRelevant({
          projectPath: this.targetPath,
          packages: vulnPackages,
        })
      : [];

    // Build the prompt
    const prompt = buildStrategyPrompt({
      report,
      targetGrade: this.targetGrade,
      targetScore: this.targetScore,
      pastIterations: this.iterations,
      memories,
    });

    try {
      let rawResponse;

      if (this.streamThoughts) {
        // Stream the LLM's thinking to SSE clients
        rawResponse = await this.llm.chat(
          [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: prompt },
          ],
          {
            format: "json",
            stream: true,
            onThought: (partialText) => {
              this._emit("iter:thinking", {
                iteration: iterNum,
                partial: partialText,
                type: "strategy",
              });
            },
          },
        );
      } else {
        rawResponse = await this.llm.chat(
          [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: prompt },
          ],
          { format: "json" },
        );
      }

      const parsed = parseStrategyResponse(rawResponse.content);

      // Record the thought
      this.thoughts.push({
        iteration: iterNum,
        type: "strategy",
        thinking: parsed.thinking,
        action: parsed.action,
        confidence: parsed.confidence,
        timestamp: new Date().toISOString(),
        llmDuration: rawResponse.totalDuration,
      });

      this._emit("iter:thought", {
        iteration: iterNum,
        type: "strategy",
        thinking: parsed.thinking,
        action: parsed.action,
        reason: parsed.reason,
        confidence: parsed.confidence,
        risk: parsed.risk_assessment,
        priority_packages: parsed.priority_packages,
        wasFallback: parsed._fallback,
      });

      return parsed;
    } catch (err) {
      this._emit("llm:error", {
        iteration: iterNum,
        phase: "think",
        error: err.message,
        fallback: "rules",
      });

      // Fall back to rules
      return this._ruleBasedDecide(report);
    }
  }

  /* ---------------------------------------------------------------- */
  /*  ACT — LLM-driven tool calling loop                               */
  /* ---------------------------------------------------------------- */

  async _llmToolLoop(report, strategy, iterNum) {
    const result = {
      success: false,
      exitCode: null,
      toolCalls: [],
    };

    const maxCalls = Math.min(this.guardrails.maxToolCalls, 10); // per-iteration cap
    const toolHistory = [];

    const observation = {
      score: report.score,
      summary: report.audit?.summary,
      vulnerabilities: (report.audit?.vulnerabilities || []).slice(0, 15).map((v) => ({
        name: v.name,
        severity: v.severity,
        title: v.title,
        fixAvailable: v.fixAvailable?.available || false,
        fixVersion: v.fixAvailable?.version || null,
        isSemVerMajor: v.fixAvailable?.isSemVerMajor || false,
      })),
      strategy: strategy.action,
      priority_packages: strategy.priority_packages || [],
    };

    const memories = this.memory
      ? this.memory.getRelevant({
          projectPath: this.targetPath,
          packages: (report.audit?.vulnerabilities || []).map((v) => v.name),
        })
      : [];

    for (let i = 0; i < maxCalls; i++) {
      if (this._stopped) break;

      const prompt = buildToolCallPrompt({
        goal: `Fix vulnerabilities to reach grade ${this.targetGrade} (score >= ${this.targetScore}). Current score: ${report.score.value}`,
        observation,
        availableTools: this.tools.getDefinitions(),
        history: toolHistory,
        memories,
      });

      let toolCall;
      try {
        const llmResult = await this.llm.chat(
          [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: prompt },
          ],
          { format: "json" },
        );

        toolCall = parseToolCallResponse(llmResult.content, this.tools.getToolNames());
      } catch (err) {
        this._emit("llm:error", {
          iteration: iterNum,
          phase: "tool_call",
          error: err.message,
        });
        break;
      }

      // LLM says "none" — done with tools
      if (toolCall.tool === "none") {
        this._emit("iter:tool:none", {
          iteration: iterNum,
          thinking: toolCall.thinking,
          reason: toolCall.expected_outcome,
        });

        this.thoughts.push({
          iteration: iterNum,
          type: "tool_done",
          thinking: toolCall.thinking,
          timestamp: new Date().toISOString(),
        });
        break;
      }

      // Execute the tool
      this._emit("iter:tool:start", {
        iteration: iterNum,
        tool: toolCall.tool,
        parameters: toolCall.parameters,
        thinking: toolCall.thinking,
      });

      const execResult = await this.tools.execute(toolCall.tool, toolCall.parameters, this.targetPath);

      const callRecord = {
        tool: toolCall.tool,
        parameters: toolCall.parameters,
        thinking: toolCall.thinking,
        success: execResult.success,
        summary: execResult.summary,
        error: execResult.error || null,
      };

      result.toolCalls.push(callRecord);
      toolHistory.push(callRecord);

      this._emit("iter:tool:done", {
        iteration: iterNum,
        tool: toolCall.tool,
        success: execResult.success,
        summary: execResult.summary,
      });

      this.thoughts.push({
        iteration: iterNum,
        type: "tool_call",
        tool: toolCall.tool,
        thinking: toolCall.thinking,
        success: execResult.success,
        summary: execResult.summary,
        timestamp: new Date().toISOString(),
      });

      if (!execResult.success) {
        this._emit("iter:tool:error", {
          iteration: iterNum,
          tool: toolCall.tool,
          error: execResult.error,
        });
      }
    }

    result.success = result.toolCalls.some((tc) => tc.success);
    result.exitCode = result.success ? 0 : 1;
    return result;
  }

  /* ---------------------------------------------------------------- */
  /*  Standard fix execution (non-AI)                                  */
  /* ---------------------------------------------------------------- */

  _executeStandardFix(isForce, iterNum) {
    this._emit("iter:fix:start", { iteration: iterNum, force: isForce });

    let fixResult;
    try {
      fixResult = this.scanner.fix(this.targetPath, isForce);
    } catch (err) {
      this._emit("iter:fix:error", { iteration: iterNum, error: err.message });
      return { success: false, exitCode: 1, error: err.message };
    }

    this._emit("iter:fix:done", {
      iteration: iterNum,
      force: isForce,
      exitCode: fixResult.exitCode,
    });

    return fixResult;
  }

  /* ---------------------------------------------------------------- */
  /*  Pin override execution                                           */
  /* ---------------------------------------------------------------- */

  async _executePinOverride(strategy) {
    const result = { success: false, exitCode: null, toolCalls: [] };

    for (const pkgSpec of strategy.priority_packages || []) {
      const [pkg, version] = pkgSpec.includes("@") ? [pkgSpec.substring(0, pkgSpec.lastIndexOf("@")), pkgSpec.substring(pkgSpec.lastIndexOf("@") + 1)] : [pkgSpec, "*"];

      const execResult = await this.tools.execute("add_override", { package: pkg, version: version || "*" }, this.targetPath);

      result.toolCalls.push({
        tool: "add_override",
        parameters: { package: pkg, version },
        success: execResult.success,
        summary: execResult.summary,
      });

      if (execResult.success) result.success = true;
    }

    result.exitCode = result.success ? 0 : 1;
    return result;
  }

  /* ---------------------------------------------------------------- */
  /*  Failure analysis (AI-powered)                                    */
  /* ---------------------------------------------------------------- */

  async _analyzeFailure(iteration) {
    if (!this._llmAvailable || !this.llm) return false;

    this._emit("iter:failure_analysis:start", {
      iteration: iteration.number,
    });

    const memories = this.memory ? this.memory.getRelevant({ projectPath: this.targetPath }) : [];

    const prompt = buildFailureAnalysisPrompt({
      beforeReport: { score: { value: iteration.beforeScore }, audit: { summary: { total: iteration.beforeVulns } } },
      afterReport: { score: { value: iteration.afterScore }, audit: { summary: { total: iteration.afterVulns }, vulnerabilities: [] } },
      strategy: iteration.strategy,
      fixResult: iteration.fixResult,
      memories,
    });

    try {
      const llmResult = await this.llm.chat(
        [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: prompt },
        ],
        {
          format: "json",
          stream: this.streamThoughts,
          onThought: this.streamThoughts
            ? (partial) => {
                this._emit("iter:thinking", {
                  iteration: iteration.number,
                  partial,
                  type: "failure_analysis",
                });
              }
            : undefined,
        },
      );

      const analysis = parseFailureAnalysisResponse(llmResult.content);

      this.thoughts.push({
        iteration: iteration.number,
        type: "failure_analysis",
        thinking: analysis.thinking,
        root_cause: analysis.root_cause,
        next_action: analysis.next_action,
        timestamp: new Date().toISOString(),
      });

      this._emit("iter:failure_analysis:done", {
        iteration: iteration.number,
        thinking: analysis.thinking,
        root_cause: analysis.root_cause,
        next_action: analysis.next_action,
        next_reason: analysis.next_reason,
        confidence: analysis.confidence,
      });

      // Save learning to memory
      if (this.memory && analysis.learning) {
        this.memory.saveFailure({
          projectPath: this.targetPath,
          strategy: iteration.strategy?.action || "unknown",
          reason: analysis.root_cause,
          learning: analysis.learning,
        });
      }

      // Continue only if LLM suggests a non-skip action with reasonable confidence
      const shouldContinue = analysis.next_action !== "skip" && analysis.next_action !== "manual_review" && analysis.confidence > 0.3;

      if (shouldContinue) {
        this._nextStrategyHint = analysis;
      }

      return shouldContinue;
    } catch (err) {
      this._emit("llm:error", {
        iteration: iteration.number,
        phase: "failure_analysis",
        error: err.message,
      });
      return false;
    }
  }

  /* ---------------------------------------------------------------- */
  /*  LEARN — Save iteration results to memory                         */
  /* ---------------------------------------------------------------- */

  _learn(iter, beforeReport, afterReport) {
    if (!this.memory) return;

    const improved = (iter.afterScore || 0) > (iter.beforeScore || 0);

    // Save strategy outcome
    this.memory.saveStrategy({
      projectPath: this.targetPath,
      strategy: iter.strategy?.action || "unknown",
      success: improved,
      scoreBefore: iter.beforeScore,
      scoreAfter: iter.afterScore,
      vulnsBefore: iter.beforeVulns,
      vulnsAfter: iter.afterVulns,
      notes: iter.strategy?.reason || "",
    });

    // Save per-package results for targeted fixes
    if (iter.toolCalls && iter.toolCalls.length > 0) {
      for (const call of iter.toolCalls) {
        if (call.tool === "npm_install_package" || call.tool === "add_override") {
          this.memory.savePackageFix({
            packageName: call.parameters?.package || "unknown",
            vulnerability: "",
            fixAction: `${call.tool}: ${JSON.stringify(call.parameters)}`,
            success: call.success,
            notes: call.summary || "",
          });
        }
      }
    }

    this._emit("iter:learn", {
      iteration: iter.number,
      memorySaved: true,
      memoryStats: this.memory.getStats(),
    });
  }

  /* ---------------------------------------------------------------- */
  /*  AI Summary generation                                            */
  /* ---------------------------------------------------------------- */

  async _generateAISummary(summary) {
    try {
      const prompt = buildRunSummaryPrompt(summary);
      const llmResult = await this.llm.chat(
        [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: prompt },
        ],
        { format: "json" },
      );

      const parsed = parseRunSummaryResponse(llmResult.content);
      summary.aiSummary = parsed;

      this._emit("run:ai_summary", {
        summary: parsed.summary,
        key_actions: parsed.key_actions_taken,
        remaining: parsed.remaining_issues,
        recommendations: parsed.manual_recommendations,
      });
    } catch (err) {
      this._emit("llm:error", {
        phase: "summary",
        error: err.message,
      });
    }
  }

  /* ---------------------------------------------------------------- */
  /*  Rule-based decision (fallback when LLM unavailable)              */
  /* ---------------------------------------------------------------- */

  _ruleBasedDecide(report) {
    const vulns = report.audit.vulnerabilities || [];
    const fixable = vulns.filter((v) => v.fixAvailable?.available);
    const safeFixable = fixable.filter((v) => !v.fixAvailable?.isSemVerMajor);
    const breakingOnly = fixable.filter((v) => v.fixAvailable?.isSemVerMajor);

    if (fixable.length === 0) {
      return {
        action: "skip",
        reason: `No auto-fixable vulnerabilities found (${vulns.length} total, none fixable)`,
        thinking: "Rule-based: No fixable vulnerabilities detected.",
        priority_packages: [],
        risk_assessment: "low",
        confidence: 1.0,
      };
    }

    const prevIterations = this.iterations;
    const triedSafe = prevIterations.some((it) => it.strategy?.action === "safe_fix");
    const triedForce = prevIterations.some((it) => it.strategy?.action === "force_fix");

    if (safeFixable.length > 0 && !triedSafe) {
      return {
        action: "safe_fix",
        reason: `${safeFixable.length} vulnerabilit${safeFixable.length === 1 ? "y" : "ies"} fixable with non-breaking updates`,
        thinking: "Rule-based: Safe fixes available, trying non-breaking updates first.",
        priority_packages: safeFixable.slice(0, 5).map((v) => v.name),
        risk_assessment: "low",
        confidence: 0.8,
      };
    }

    if (breakingOnly.length > 0 && this.allowForce && !triedForce) {
      return {
        action: "force_fix",
        reason: `${breakingOnly.length} remaining vulnerabilit${breakingOnly.length === 1 ? "y" : "ies"} require major version bumps`,
        thinking: "Rule-based: Only breaking fixes remain, escalating to force fix.",
        priority_packages: breakingOnly.slice(0, 5).map((v) => v.name),
        risk_assessment: "high",
        confidence: 0.6,
      };
    }

    if (fixable.length > 0 && this.allowForce && !triedForce) {
      return {
        action: "force_fix",
        reason: `Safe fix didn't resolve all issues — ${fixable.length} remain, trying force fix`,
        thinking: "Rule-based: Safe fix incomplete, escalating to force.",
        priority_packages: fixable.slice(0, 5).map((v) => v.name),
        risk_assessment: "high",
        confidence: 0.5,
      };
    }

    return {
      action: "skip",
      reason: "All available fix strategies have been attempted",
      thinking: "Rule-based: All strategies exhausted.",
      priority_packages: [],
      risk_assessment: "low",
      confidence: 1.0,
    };
  }

  /* ---------------------------------------------------------------- */
  /*  Git safety                                                       */
  /* ---------------------------------------------------------------- */

  async _gitSafety() {
    this._emit("git:safety:start", {});

    // Check if it's a git repo
    const gitCheck = spawnSync("git", ["rev-parse", "--is-inside-work-tree"], {
      cwd: this.targetPath,
      encoding: "utf8",
    });

    if (gitCheck.status !== 0) {
      this._emit("git:safety:skip", { reason: "Not a git repository" });
      return;
    }

    // Check for uncommitted changes
    const statusCheck = spawnSync("git", ["status", "--porcelain"], {
      cwd: this.targetPath,
      encoding: "utf8",
    });

    const hasChanges = (statusCheck.stdout || "").trim().length > 0;

    if (hasChanges) {
      spawnSync("git", ["stash", "push", "-m", `repo-fixer-agent-backup-${this.runId}`], {
        cwd: this.targetPath,
        encoding: "utf8",
      });
      this._emit("git:safety:stashed", { message: "Stashed uncommitted changes as backup" });
    } else {
      this._emit("git:safety:clean", { message: "Working tree is clean" });
    }

    // Create a lightweight tag as a restore point
    const tagName = `rfa-backup-${this.runId.slice(0, 19)}`;
    spawnSync("git", ["tag", tagName], {
      cwd: this.targetPath,
      encoding: "utf8",
    });
    this._emit("git:safety:done", { tag: tagName });
  }

  /* ---------------------------------------------------------------- */
  /*  Summary builder                                                  */
  /* ---------------------------------------------------------------- */

  _buildSummary() {
    const first = this.iterations[0];
    const last = this.iterations[this.iterations.length - 1];

    return {
      runId: this.runId,
      status: this.status,
      targetPath: this.targetPath,
      targetGrade: this.targetGrade,
      targetScore: this.targetScore,
      mode: this.mode,
      config: {
        allowForce: this.allowForce,
        maxIterations: this.maxIterations,
        gitSafety: this.gitSafety,
        llmAvailable: this._llmAvailable,
        enableMemory: this.enableMemory,
        enableToolUse: this.enableToolUse,
      },
      before: first ? { score: first.beforeScore, vulns: first.beforeVulns } : null,
      after: last
        ? {
            score: last.afterScore,
            vulns: last.afterVulns,
            reportId: last.report?.id,
          }
        : null,
      iterations: this.iterations.map((it) => ({
        number: it.number,
        strategy: it.strategy?.action || null,
        reason: it.strategy?.reason || null,
        thinking: it.thinking || null,
        confidence: it.strategy?.confidence || null,
        risk: it.strategy?.risk_assessment || null,
        beforeScore: it.beforeScore,
        afterScore: it.afterScore,
        beforeVulns: it.beforeVulns,
        afterVulns: it.afterVulns,
        result: it.result,
        toolCalls: (it.toolCalls || []).length,
        reportId: it.report?.id || null,
      })),
      totalIterations: this.iterations.length,
      duration: this.endTime - this.startTime,
      reachedTarget: last?.afterScore >= this.targetScore,
      finalReportId: last?.report?.id || null,
      // AI-specific fields
      thoughts: this.thoughts,
      aiSummary: null, // Populated by _generateAISummary
      memoryStats: this.memory ? this.memory.getStats() : null,
      guardrailLog: this.guardrails ? this.guardrails.getLog() : [],
    };
  }

  /* ---------------------------------------------------------------- */
  /*  Helpers                                                          */
  /* ---------------------------------------------------------------- */

  _emit(event, data) {
    const payload = {
      event,
      timestamp: new Date().toISOString(),
      runId: this.runId,
      ...data,
    };
    this.emit("event", payload);
    this.emit(event, payload);
  }

  _genId() {
    return new Date().toISOString().replace(/[:.]/g, "-");
  }
}

module.exports = { AgentRunner };
