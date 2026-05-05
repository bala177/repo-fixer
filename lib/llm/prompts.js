/* ================================================================== */
/*  Prompt Templates — All LLM prompts used by the AI Agent            */
/* ================================================================== */

/**
 * System prompt that defines the agent's identity and capabilities.
 */
const SYSTEM_PROMPT = `You are an expert Node.js security remediation agent. Your job is to analyze npm audit vulnerability reports and decide the best strategy to fix them.

You have deep knowledge of:
- npm dependency resolution and semver versioning
- Common CVEs in the Node.js ecosystem
- Safe vs breaking dependency updates
- The npm "overrides" field for pinning transitive dependencies
- Alternative packages when a library is deprecated or unfixable

You are methodical, cautious, and always explain your reasoning. You prioritize:
1. Critical and high severity vulnerabilities first
2. Non-breaking fixes before breaking changes
3. Targeted fixes over broad force-updates
4. Safety — never suggest removing packages without understanding impact

When responding, ALWAYS use the exact JSON format requested. Do not add markdown formatting or code fences.`;

/**
 * Build the strategy decision prompt.
 * The LLM analyzes the scan report and past iterations to pick the best next action.
 *
 * @param {object} params
 * @param {object} params.report        - full scan report
 * @param {string} params.targetGrade   - target grade (A/B/C/D)
 * @param {number} params.targetScore   - target score (0-100)
 * @param {Array}  params.pastIterations - previous iteration summaries
 * @param {Array}  params.memories      - relevant past memories
 * @returns {string}
 */
function buildStrategyPrompt(params) {
  const { report, targetGrade, targetScore, pastIterations, memories } = params;

  const vulnSummary = report.audit?.summary || {};
  const vulns = report.audit?.vulnerabilities || [];
  const score = report.score || {};
  const outdated = report.outdated?.packages || [];

  // Compact vulnerability list for the prompt
  const vulnList = vulns.slice(0, 30).map((v) => ({
    name: v.name,
    severity: v.severity,
    title: v.title,
    fixAvailable: v.fixAvailable?.available || false,
    isSemVerMajor: v.fixAvailable?.isSemVerMajor || false,
    fixVersion: v.fixAvailable?.version || null,
    isDirect: v.isDirect || false,
  }));

  // Past iteration summaries
  const iterHistory = (pastIterations || []).map((it) => ({
    iteration: it.number,
    strategy: it.strategy?.action,
    reason: it.strategy?.reason,
    beforeScore: it.beforeScore,
    afterScore: it.afterScore,
    result: it.result,
  }));

  const memoryContext = (memories || []).length > 0 ? `\n\nRELEVANT MEMORIES FROM PAST RUNS:\n${memories.map((m) => `- ${m.summary}`).join("\n")}` : "";

  return `Analyze this npm security scan and decide the best fix strategy.

CURRENT STATE:
- Score: ${score.value}/100 (Grade ${score.grade})
- Target: Grade ${targetGrade} (score >= ${targetScore})
- Total vulnerabilities: ${vulnSummary.total || 0}
  - Critical: ${vulnSummary.critical || 0}
  - High: ${vulnSummary.high || 0}
  - Moderate: ${vulnSummary.moderate || 0}
  - Low: ${vulnSummary.low || 0}
- Fixable count: ${score.fixableCount || 0}
- Outdated packages: ${outdated.length}

VULNERABILITIES (top ${vulnList.length}):
${JSON.stringify(vulnList, null, 2)}

${iterHistory.length > 0 ? `PREVIOUS ITERATIONS:\n${JSON.stringify(iterHistory, null, 2)}` : "No previous iterations."}
${memoryContext}

AVAILABLE STRATEGIES:
1. "safe_fix"      — Run \`npm audit fix\` (non-breaking updates only)
2. "force_fix"     — Run \`npm audit fix --force\` (allows semver-major breaking changes)
3. "targeted_fix"  — Install specific package versions: \`npm install pkg@version\`
4. "pin_override"  — Add overrides in package.json to pin transitive dependencies
5. "skip"          — Nothing useful can be done automatically
6. "manual_review" — Flag specific issues for human review with guidance

Respond ONLY with this JSON (no markdown, no fences):
{
  "thinking": "Your step-by-step analysis of the situation...",
  "action": "one of the strategy names above",
  "reason": "One-sentence human-readable explanation",
  "priority_packages": ["pkg1@version", "pkg2@version"],
  "risk_assessment": "low | medium | high",
  "confidence": 0.0 to 1.0,
  "details": "Any additional context or notes"
}`;
}

/**
 * Build the failure analysis prompt.
 * After a fix attempt fails or shows no improvement, the LLM reasons about why.
 *
 * @param {object} params
 * @param {object} params.beforeReport   - scan report before fix
 * @param {object} params.afterReport    - scan report after fix
 * @param {object} params.strategy       - strategy that was used
 * @param {object} params.fixResult      - result of the fix command
 * @param {Array}  params.memories       - relevant memories
 * @returns {string}
 */
function buildFailureAnalysisPrompt(params) {
  const { beforeReport, afterReport, strategy, fixResult, memories } = params;

  const beforeScore = beforeReport.score?.value || 0;
  const afterScore = afterReport.score?.value || 0;
  const beforeVulns = beforeReport.audit?.summary?.total || 0;
  const afterVulns = afterReport.audit?.summary?.total || 0;

  const remainingVulns = (afterReport.audit?.vulnerabilities || []).slice(0, 20).map((v) => ({
    name: v.name,
    severity: v.severity,
    title: v.title,
    fixAvailable: v.fixAvailable?.available || false,
    isSemVerMajor: v.fixAvailable?.isSemVerMajor || false,
  }));

  const memoryContext = (memories || []).length > 0 ? `\n\nRELEVANT MEMORIES:\n${memories.map((m) => `- ${m.summary}`).join("\n")}` : "";

  return `A fix attempt did not achieve the desired improvement. Analyze why and suggest what to try next.

FIX ATTEMPT:
- Strategy used: ${strategy?.action || "unknown"}
- Reason: ${strategy?.reason || "unknown"}
- Fix exit code: ${fixResult?.exitCode ?? "unknown"}
- Fix success: ${fixResult?.success ?? "unknown"}

RESULTS:
- Score: ${beforeScore} → ${afterScore} (${afterScore > beforeScore ? "improved" : afterScore === beforeScore ? "no change" : "worsened"})
- Vulnerabilities: ${beforeVulns} → ${afterVulns}

REMAINING VULNERABILITIES (top ${remainingVulns.length}):
${JSON.stringify(remainingVulns, null, 2)}
${memoryContext}

Respond ONLY with this JSON (no markdown, no fences):
{
  "thinking": "Step-by-step analysis of why the fix didn't work...",
  "root_cause": "Brief explanation of the root cause",
  "next_action": "safe_fix | force_fix | targeted_fix | pin_override | skip | manual_review",
  "next_reason": "Why this action should work",
  "priority_packages": ["pkg1@version"],
  "risk_assessment": "low | medium | high",
  "confidence": 0.0 to 1.0,
  "learning": "What should be remembered for future runs"
}`;
}

/**
 * Build a prompt for the LLM to select and call a tool.
 *
 * @param {object} params
 * @param {string} params.goal           - what the agent is trying to achieve
 * @param {object} params.observation    - current state/scan results
 * @param {Array}  params.availableTools - tool definitions
 * @param {Array}  params.history        - previous tool calls in this iteration
 * @param {Array}  params.memories       - relevant memories
 * @returns {string}
 */
function buildToolCallPrompt(params) {
  const { goal, observation, availableTools, history, memories } = params;

  const toolDefs = availableTools.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: t.parameters,
  }));

  const historyText = (history || []).length > 0 ? `\nPREVIOUS TOOL CALLS IN THIS ITERATION:\n${history.map((h, i) => `${i + 1}. Called "${h.tool}" → ${h.success ? "Success" : "Failed"}: ${h.summary || ""}`).join("\n")}` : "";

  const memoryText = (memories || []).length > 0 ? `\nMEMORIES:\n${memories.map((m) => `- ${m.summary}`).join("\n")}` : "";

  return `You are deciding which tool to use next to fix npm security vulnerabilities.

GOAL: ${goal}

CURRENT OBSERVATION:
${JSON.stringify(observation, null, 2)}
${historyText}
${memoryText}

AVAILABLE TOOLS:
${JSON.stringify(toolDefs, null, 2)}

RULES:
- Pick the single best tool to call next
- If the goal is already achieved, use "none" as the tool
- If no tool can help, use "none" and explain why
- Always provide the correct parameters

Respond ONLY with this JSON (no markdown, no fences):
{
  "thinking": "Why I'm choosing this tool...",
  "tool": "tool_name or none",
  "parameters": { ... },
  "expected_outcome": "What I expect this tool call to achieve"
}`;
}

/**
 * Build a prompt for generating a human-readable summary of an agent run.
 *
 * @param {object} summary - agent run summary
 * @returns {string}
 */
function buildRunSummaryPrompt(summary) {
  return `Summarize this security remediation agent run in 2-3 sentences for a developer audience.

RUN DATA:
${JSON.stringify(summary, null, 2)}

Write a concise, actionable summary. Mention key facts: starting/ending score, what was fixed, what remains. If there are remaining vulnerabilities, briefly suggest manual steps.

Respond ONLY with this JSON (no markdown, no fences):
{
  "summary": "Your 2-3 sentence summary here",
  "key_actions_taken": ["action1", "action2"],
  "remaining_issues": ["issue1", "issue2"],
  "manual_recommendations": ["recommendation1"]
}`;
}

module.exports = {
  SYSTEM_PROMPT,
  buildStrategyPrompt,
  buildFailureAnalysisPrompt,
  buildToolCallPrompt,
  buildRunSummaryPrompt,
};
