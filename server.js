const express = require("express");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { Scanner } = require("./lib/scanner");
const { AgentRunner } = require("./lib/agent-runner");
const { loadConfig, createLLMProvider } = require("./lib/config");

const app = express();
const scanner = new Scanner();
const REPORTS_DIR = path.join(__dirname, "reports");

/** Load config + create LLM provider (once at startup) */
const config = loadConfig();
let llmProvider = null;
try {
  llmProvider = createLLMProvider(config);
} catch (err) {
  console.warn(`  ⚠ LLM provider init skipped: ${err.message}`);
}

/** Track the actual runtime port (set in startServer) */
let actualPort = config.server.port;

/** Active agent runs — Map<runId, AgentRunner> */
const agentRuns = new Map();
/** SSE clients per runId — Map<runId, Set<Response>> */
const agentClients = new Map();

/* ------------------------------------------------------------------ */
/*  Middleware                                                          */
/* ------------------------------------------------------------------ */

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(express.static(path.join(__dirname, "public")));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

/**
 * Group all scan reports by project path.
 * Returns an array of project objects sorted by most-recently-scanned.
 */
function getProjects(reportsDir) {
  const reports = scanner.loadReports(reportsDir);
  const map = new Map();

  for (const r of reports) {
    const key = r.target.path;
    if (!map.has(key)) {
      map.set(key, {
        path: r.target.path,
        packageName: r.target.packageName,
        packageVersion: r.target.packageVersion,
        latestScan: r,
        scans: [],
      });
    }
    map.get(key).scans.push({
      id: r.id,
      timestamp: r.timestamp,
      grade: r.score?.grade || "?",
      color: r.score?.color || "#64748b",
      value: r.score?.value ?? 0,
      totalVulns: r.score?.totalVulns ?? 0,
    });
  }

  // Update latest scan info + sort scans newest first
  for (const proj of map.values()) {
    proj.scans.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    // Ensure latestScan is the most recent
    const latestId = proj.scans[0].id;
    const latestReport = reports.find((r) => r.id === latestId);
    if (latestReport) proj.latestScan = latestReport;
    proj.packageName = proj.latestScan.target.packageName;
    proj.packageVersion = proj.latestScan.target.packageVersion;
    proj.scanCount = proj.scans.length;
    proj.grade = proj.latestScan.score?.grade || "?";
    proj.color = proj.latestScan.score?.color || "#64748b";
    proj.scoreValue = proj.latestScan.score?.value ?? 0;
    proj.totalVulns = proj.latestScan.score?.totalVulns ?? 0;
    proj.lastScanned = proj.latestScan.timestamp;
  }

  return [...map.values()].sort((a, b) => b.lastScanned.localeCompare(a.lastScanned));
}

/**
 * Enrich a report with OWASP, supply-chain, compliance, and risk-matrix data
 * (for old reports that pre-date these scanner additions).
 */
function enrichReport(report) {
  if (!report || report.owasp) return report; // already enriched or null
  const vulns = report.audit?.vulnerabilities || [];
  const deps = report.audit?.dependencies || {};
  report.owasp = scanner.computeOwaspImpact(vulns);
  report.supplyChain = scanner.computeSupplyChainRisk(vulns, deps);
  report.compliance = scanner.computeCompliancePosture(report.owasp);
  report.riskMatrix = scanner.computeRiskMatrix(vulns);
  return report;
}

/* ------------------------------------------------------------------ */
/*  View routes                                                        */
/* ------------------------------------------------------------------ */

app.get("/", (_req, res) => {
  const reports = scanner.loadReports(REPORTS_DIR);
  let latest = reports[0] || null;
  if (latest) latest = enrichReport(latest);
  const projects = getProjects(REPORTS_DIR);
  res.render("dashboard", { reports, latest, projects });
});

app.get("/scan/:id", (req, res) => {
  const report = scanner.loadReport(REPORTS_DIR, req.params.id);
  if (!report) {
    return res.status(404).render("dashboard", {
      reports: scanner.loadReports(REPORTS_DIR),
      latest: null,
      projects: getProjects(REPORTS_DIR),
      error: "Scan not found",
    });
  }
  // Ensure score exists (older reports may lack it)
  if (!report.score) {
    report.score = scanner.computeSecurityScore(report.audit, report.outdated);
  }
  const projects = getProjects(REPORTS_DIR);
  const fixed = req.query.fixed === "true";
  res.render("scan", { report, projects, fixed });
});

/* ---- Settings page ------------------------------------------------ */
app.get("/settings", (_req, res) => {
  const pkg = require("./package.json");
  res.render("settings", {
    config: {
      llm: {
        provider: config.llm.provider,
        fallback: config.llm.fallback,
        model: config.llm.ollama.model,
        baseUrl: config.llm.ollama.baseUrl,
        temperature: config.llm.ollama.temperature,
        timeout: config.llm.ollama.timeout,
        numCtx: config.llm.ollama.numCtx,
      },
      agent: {
        ...config.agent,
        defaultGrade: config.agent.defaultTargetGrade,
      },
      memory: config.memory,
      server: { ...config.server, port: actualPort },
    },
    appVersion: pkg.version,
    nodeVersion: process.version,
    reportsDir: REPORTS_DIR,
  });
});

/* ------------------------------------------------------------------ */
/*  Action routes (form posts from web UI)                             */
/* ------------------------------------------------------------------ */

app.post("/scan", (req, res) => {
  const targetPath = req.body.targetPath?.trim();
  if (!targetPath) return res.redirect("/?error=No+path+provided");

  try {
    const resolvedPath = path.resolve(targetPath);
    const report = scanner.scan(resolvedPath);
    scanner.saveReport(report, REPORTS_DIR);
    return res.redirect(`/scan/${report.id}`);
  } catch (e) {
    return res.redirect(`/?error=${encodeURIComponent(e.message)}`);
  }
});

app.post("/fix", (req, res) => {
  const targetPath = req.body.targetPath?.trim();
  const force = req.body.force === "true";
  if (!targetPath) return res.redirect("/?error=No+path+provided");

  try {
    const resolvedPath = path.resolve(targetPath);
    scanner.fix(resolvedPath, force);

    // Re-scan after fix
    const report = scanner.scan(resolvedPath);
    scanner.saveReport(report, REPORTS_DIR);
    return res.redirect(`/scan/${report.id}?fixed=true`);
  } catch (e) {
    return res.redirect(`/?error=${encodeURIComponent(e.message)}`);
  }
});

/* ------------------------------------------------------------------ */
/*  API routes (JSON)                                                  */
/* ------------------------------------------------------------------ */

app.get("/api/scans", (_req, res) => {
  res.json(scanner.loadReports(REPORTS_DIR));
});

app.post("/api/fix", (req, res) => {
  const targetPath = (req.body.targetPath || "").trim();
  const force = req.body.force === true || req.body.force === "true";
  if (!targetPath) return res.status(400).json({ error: "No path provided" });

  try {
    const resolvedPath = path.resolve(targetPath);
    const fixResult = scanner.fix(resolvedPath, force);

    // Re-scan after fix
    const report = scanner.scan(resolvedPath);
    scanner.saveReport(report, REPORTS_DIR);

    return res.json({
      success: true,
      fixResult,
      report: { id: report.id, score: report.score },
    });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

app.get("/api/browse", (req, res) => {
  const dirPath = req.query.path || os.homedir();
  const resolved = path.resolve(dirPath);
  try {
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      return res.status(400).json({ error: "Invalid directory" });
    }

    const entries = fs.readdirSync(resolved, { withFileTypes: true });
    const dirs = entries
      .filter((e) => e.isDirectory() && !e.name.startsWith("."))
      .map((e) => ({
        name: e.name,
        path: path.join(resolved, e.name),
        hasPackageJson: fs.existsSync(path.join(resolved, e.name, "package.json")),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    const hasPackageJson = fs.existsSync(path.join(resolved, "package.json"));

    res.json({
      current: resolved,
      parent: path.dirname(resolved) !== resolved ? path.dirname(resolved) : null,
      hasPackageJson,
      directories: dirs,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get("/api/projects", (_req, res) => {
  res.json(getProjects(REPORTS_DIR));
});

app.get("/api/projects/scans", (req, res) => {
  const projPath = req.query.path;
  if (!projPath) return res.status(400).json({ error: "path query param required" });
  const projects = getProjects(REPORTS_DIR);
  const proj = projects.find((p) => p.path === projPath);
  if (!proj) return res.status(404).json({ error: "Project not found" });
  res.json(proj);
});

app.get("/api/scans/:id", (req, res) => {
  const report = scanner.loadReport(REPORTS_DIR, req.params.id);
  if (!report) return res.status(404).json({ error: "Not found" });
  res.json(report);
});

/* ------------------------------------------------------------------ */
/*  Delete API routes                                                  */
/* ------------------------------------------------------------------ */

/** Helper: rebuild latest.json after any deletion. */
function rebuildLatestJson() {
  const reports = scanner.loadReports(REPORTS_DIR);
  const latestFile = path.join(REPORTS_DIR, "latest.json");
  if (reports.length > 0) {
    fs.writeFileSync(latestFile, JSON.stringify(reports[0], null, 2), "utf8");
  } else {
    // No reports left — remove latest.json
    try {
      fs.unlinkSync(latestFile);
    } catch {
      /* ignore */
    }
  }
  // Also remove latest.md if present
  try {
    const mdFile = path.join(REPORTS_DIR, "latest.md");
    if (reports.length === 0 && fs.existsSync(mdFile)) fs.unlinkSync(mdFile);
  } catch {
    /* ignore */
  }
}

/** Delete a single scan report. */
app.delete("/api/scans/:id", (req, res) => {
  const scanId = req.params.id;
  const filePath = path.join(REPORTS_DIR, `${scanId}.json`);

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: "Scan not found" });
  }

  try {
    fs.unlinkSync(filePath);
    rebuildLatestJson();
    return res.json({ success: true, deleted: scanId });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

/** Delete all scan reports for a project (by target path). */
app.delete("/api/project", (req, res) => {
  const projectPath = (req.body.projectPath || "").trim();
  if (!projectPath) return res.status(400).json({ error: "projectPath required" });

  const reports = scanner.loadReports(REPORTS_DIR);
  const toDelete = reports.filter((r) => r.target.path === projectPath);

  if (toDelete.length === 0) {
    return res.status(404).json({ error: "No scans found for this project" });
  }

  const deleted = [];
  const errors = [];
  for (const r of toDelete) {
    try {
      const fp = path.join(REPORTS_DIR, `${r.id}.json`);
      if (fs.existsSync(fp)) {
        fs.unlinkSync(fp);
        deleted.push(r.id);
      }
    } catch (e) {
      errors.push({ id: r.id, error: e.message });
    }
  }

  rebuildLatestJson();
  return res.json({ success: true, deleted, errors, projectPath });
});

/* ------------------------------------------------------------------ */
/*  Agent API routes (autonomous loop)                                 */
/* ------------------------------------------------------------------ */

/** Start a new agent run. */
app.post("/api/agent/start", (req, res) => {
  const { targetPath, targetGrade, allowForce, maxIterations, gitSafety } = req.body;
  if (!targetPath) return res.status(400).json({ error: "targetPath required" });

  const runner = new AgentRunner({
    targetPath: path.resolve(targetPath),
    reportsDir: REPORTS_DIR,
    targetGrade: targetGrade || config.agent.defaultGrade || "B",
    allowForce: allowForce !== false,
    maxIterations: maxIterations || config.agent.maxIterations || 5,
    gitSafety: gitSafety !== false,
    // AI-powered options
    llm: llmProvider,
    enableMemory: config.agent.enableMemory,
    enableToolUse: config.agent.enableToolUse,
    streamThoughts: config.agent.streamThoughts,
    maxToolCalls: config.agent.maxToolCalls,
    llmFallback: config.llm.fallback,
    memoryConfig: {
      dir: config.memory.dir,
      maxEntries: config.memory.maxEntries,
    },
  });

  agentRuns.set(runner.runId, runner);
  agentClients.set(runner.runId, new Set());

  // Broadcast every event to SSE clients
  runner.on("event", (payload) => {
    const clients = agentClients.get(runner.runId);
    if (clients) {
      const data = JSON.stringify(payload);
      for (const client of clients) {
        client.write(`data: ${data}\n\n`);
      }
    }
  });

  // Start the async loop (don't await — it runs in background)
  runner.start().catch((err) => {
    console.error(`Agent ${runner.runId} error:`, err.message);
  });

  res.json({ runId: runner.runId, status: "running" });
});

/** SSE stream for a running agent. */
app.get("/api/agent/stream/:runId", (req, res) => {
  const { runId } = req.params;
  const runner = agentRuns.get(runId);
  if (!runner) return res.status(404).json({ error: "Run not found" });

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();

  // Send current state as first event
  res.write(`data: ${JSON.stringify({ event: "state:snapshot", ...runner.getState() })}\n\n`);

  // Register client
  const clients = agentClients.get(runId) || new Set();
  clients.add(res);
  agentClients.set(runId, clients);

  // Cleanup on disconnect
  req.on("close", () => {
    clients.delete(res);
  });
});

/** Get agent run state. */
app.get("/api/agent/state/:runId", (req, res) => {
  const runner = agentRuns.get(req.params.runId);
  if (!runner) return res.status(404).json({ error: "Run not found" });
  res.json(runner.getState());
});

/** Pause the agent. */
app.post("/api/agent/pause/:runId", (req, res) => {
  const runner = agentRuns.get(req.params.runId);
  if (!runner) return res.status(404).json({ error: "Run not found" });
  runner.pause();
  res.json({ status: runner.status });
});

/** Resume the agent. */
app.post("/api/agent/resume/:runId", (req, res) => {
  const runner = agentRuns.get(req.params.runId);
  if (!runner) return res.status(404).json({ error: "Run not found" });
  runner.resume();
  res.json({ status: runner.status });
});

/** Stop the agent. */
app.post("/api/agent/stop/:runId", (req, res) => {
  const runner = agentRuns.get(req.params.runId);
  if (!runner) return res.status(404).json({ error: "Run not found" });
  runner.stop();
  res.json({ status: runner.status });
});

/** List all agent runs (recent first). */
app.get("/api/agent/runs", (_req, res) => {
  const runs = [];
  for (const [id, runner] of agentRuns) {
    const s = runner.getState();
    runs.push({
      runId: id,
      status: s.status,
      targetPath: s.targetPath,
      targetGrade: s.targetGrade,
      mode: s.mode,
      llmAvailable: s.llmAvailable,
      iterations: s.iterations.length,
      elapsed: s.elapsed,
    });
  }
  runs.sort((a, b) => b.runId.localeCompare(a.runId));
  res.json(runs);
});

/* ------------------------------------------------------------------ */
/*  LLM status & config API                                            */
/* ------------------------------------------------------------------ */

/** Check LLM provider status. */
app.get("/api/llm/status", async (_req, res) => {
  if (!llmProvider) {
    return res.json({
      available: false,
      provider: null,
      reason: "No LLM provider configured",
    });
  }

  try {
    const check = await llmProvider.isAvailable();
    res.json({
      available: check.available,
      provider: config.llm.provider,
      model: check.model || config.llm.ollama.model,
      error: check.error || null,
      info: llmProvider.getInfo(),
    });
  } catch (err) {
    res.json({
      available: false,
      provider: config.llm.provider,
      error: err.message,
    });
  }
});

/** List available Ollama models. */
app.get("/api/llm/models", async (_req, res) => {
  if (!llmProvider || typeof llmProvider.listModels !== "function") {
    return res.json({ models: [], current: config.llm.ollama.model });
  }
  try {
    const models = await llmProvider.listModels();
    res.json({ models, current: llmProvider.model });
  } catch (err) {
    res.json({ models: [], current: llmProvider.model, error: err.message });
  }
});

/** Switch the active LLM model at runtime. */
app.post("/api/llm/model", (req, res) => {
  const { model } = req.body;
  if (!model || typeof model !== "string") {
    return res.status(400).json({ error: "model is required" });
  }
  if (!llmProvider) {
    return res.status(400).json({ error: "No LLM provider configured" });
  }
  llmProvider.model = model.trim();
  config.llm.ollama.model = model.trim();
  res.json({ success: true, model: llmProvider.model });
});

/** API documentation page. */
app.get("/api", (_req, res) => {
  const pkg = require("./package.json");
  res.render("api", {
    appVersion: pkg.version,
    port: actualPort,
  });
});

/** Get app configuration (sanitized — no secrets). */
app.get("/api/config", (_req, res) => {
  res.json({
    llm: {
      provider: config.llm.provider,
      fallback: config.llm.fallback,
      model: config.llm.ollama.model,
      baseUrl: config.llm.ollama.baseUrl,
    },
    agent: config.agent,
    memory: {
      dir: config.memory.dir,
      maxEntries: config.memory.maxEntries,
    },
    server: config.server,
  });
});

/* ------------------------------------------------------------------ */
/*  Memory API                                                         */
/* ------------------------------------------------------------------ */

/** Get memory stats. */
app.get("/api/memory/stats", (_req, res) => {
  const { MemoryStore } = require("./lib/llm/memory");
  const store = new MemoryStore({
    dir: config.memory.dir,
    maxEntries: config.memory.maxEntries,
  });
  res.json(store.getStats());
});

/** Clear all memory. */
app.delete("/api/memory", (_req, res) => {
  const { MemoryStore } = require("./lib/llm/memory");
  const store = new MemoryStore({
    dir: config.memory.dir,
    maxEntries: config.memory.maxEntries,
  });
  store.clear();
  res.json({ success: true, message: "Memory cleared" });
});

/* ------------------------------------------------------------------ */
/*  Server start                                                       */
/* ------------------------------------------------------------------ */

function startServer(port = config.server.port || 3500) {
  actualPort = port;
  const server = app.listen(port, "0.0.0.0", () => {
    console.log("");
    console.log("  ┌──────────────────────────────────────────────┐");
    console.log("  │   🤖  repo-fixer-agent  AI-Powered Dashboard │");
    console.log("  └──────────────────────────────────────────────┘");
    console.log("");
    console.log(`  → Local:     http://localhost:${port}`);
    console.log(`  → API:       http://localhost:${port}/api/scans`);
    console.log(`  → LLM:       ${config.llm.provider} (${config.llm.ollama.model})`);
    console.log(`  → Fallback:  ${config.llm.fallback}`);
    console.log(`  → Memory:    ${config.agent.enableMemory ? "enabled" : "disabled"}`);
    console.log(`  → Tools:     ${config.agent.enableToolUse ? "enabled" : "disabled"}`);
    console.log("");
    console.log("  Press Ctrl+C to stop");
    console.log("");

    // Async LLM check at startup
    if (llmProvider) {
      llmProvider.isAvailable().then((check) => {
        if (check.available) {
          console.log(`  ✔ LLM connected: ${check.model}`);
        } else {
          console.log(`  ⚠ LLM not available: ${check.error || "unknown"}`);
          console.log(`    Agent will use '${config.llm.fallback}' fallback mode`);
        }
        console.log("");
      });
    }
  });

  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.error(`\n  ✘ Port ${port} is already in use. Try a different port with --port <number>\n`);
    } else {
      console.error(`\n  ✘ Server error: ${err.message}\n`);
    }
    process.exit(1);
  });

  return server;
}

module.exports = { app, startServer };
