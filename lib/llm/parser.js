/* ================================================================== */
/*  LLM Response Parser — Extract structured data from LLM output      */
/* ================================================================== */

/**
 * Attempt to parse a JSON response from LLM output.
 * Handles common issues: markdown fences, trailing commas, extra text.
 *
 * @param {string} raw - raw LLM output
 * @returns {object|null} - parsed JSON or null
 */
function parseJSON(raw) {
  if (!raw || typeof raw !== "string") return null;

  let text = raw.trim();

  // Strip markdown code fences (```json ... ```)
  const fenceMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/);
  if (fenceMatch) {
    text = fenceMatch[1].trim();
  }

  // Try direct parse
  try {
    return JSON.parse(text);
  } catch {
    // continue
  }

  // Try extracting the first { ... } block
  const braceStart = text.indexOf("{");
  const braceEnd = text.lastIndexOf("}");
  if (braceStart !== -1 && braceEnd > braceStart) {
    const candidate = text.substring(braceStart, braceEnd + 1);
    try {
      return JSON.parse(candidate);
    } catch {
      // Try fixing trailing commas
      const fixed = candidate.replace(/,\s*([\]}])/g, "$1");
      try {
        return JSON.parse(fixed);
      } catch {
        // give up
      }
    }
  }

  return null;
}

/**
 * Parse and validate a strategy decision response.
 *
 * @param {string} raw - raw LLM output
 * @returns {object} - validated strategy
 */
function parseStrategyResponse(raw) {
  const parsed = parseJSON(raw);

  const VALID_ACTIONS = ["safe_fix", "force_fix", "targeted_fix", "pin_override", "skip", "manual_review"];

  if (!parsed) {
    return {
      valid: false,
      action: "safe_fix",
      reason: "Failed to parse LLM response — defaulting to safe_fix",
      thinking: "",
      priority_packages: [],
      risk_assessment: "medium",
      confidence: 0.0,
      details: `Raw output: ${(raw || "").substring(0, 200)}`,
      _fallback: true,
    };
  }

  const action = VALID_ACTIONS.includes(parsed.action) ? parsed.action : "safe_fix";

  return {
    valid: true,
    action,
    reason: parsed.reason || "No reason provided",
    thinking: parsed.thinking || "",
    priority_packages: Array.isArray(parsed.priority_packages) ? parsed.priority_packages : [],
    risk_assessment: ["low", "medium", "high"].includes(parsed.risk_assessment) ? parsed.risk_assessment : "medium",
    confidence: typeof parsed.confidence === "number" ? Math.max(0, Math.min(1, parsed.confidence)) : 0.5,
    details: parsed.details || "",
    _fallback: false,
  };
}

/**
 * Parse and validate a failure analysis response.
 *
 * @param {string} raw - raw LLM output
 * @returns {object} - validated analysis
 */
function parseFailureAnalysisResponse(raw) {
  const parsed = parseJSON(raw);

  const VALID_ACTIONS = ["safe_fix", "force_fix", "targeted_fix", "pin_override", "skip", "manual_review"];

  if (!parsed) {
    return {
      valid: false,
      thinking: "",
      root_cause: "Unable to parse LLM analysis",
      next_action: "skip",
      next_reason: "Cannot determine next action from failed parse",
      priority_packages: [],
      risk_assessment: "medium",
      confidence: 0.0,
      learning: "",
      _fallback: true,
    };
  }

  return {
    valid: true,
    thinking: parsed.thinking || "",
    root_cause: parsed.root_cause || "Unknown",
    next_action: VALID_ACTIONS.includes(parsed.next_action) ? parsed.next_action : "skip",
    next_reason: parsed.next_reason || "No reason provided",
    priority_packages: Array.isArray(parsed.priority_packages) ? parsed.priority_packages : [],
    risk_assessment: ["low", "medium", "high"].includes(parsed.risk_assessment) ? parsed.risk_assessment : "medium",
    confidence: typeof parsed.confidence === "number" ? Math.max(0, Math.min(1, parsed.confidence)) : 0.5,
    learning: parsed.learning || "",
    _fallback: false,
  };
}

/**
 * Parse and validate a tool call response.
 *
 * @param {string} raw - raw LLM output
 * @param {string[]} validToolNames - list of valid tool names
 * @returns {object} - validated tool call
 */
function parseToolCallResponse(raw, validToolNames = []) {
  const parsed = parseJSON(raw);

  if (!parsed) {
    return {
      valid: false,
      thinking: "",
      tool: "none",
      parameters: {},
      expected_outcome: "Failed to parse LLM tool call response",
      _fallback: true,
    };
  }

  const tool = parsed.tool || "none";
  const isValid = tool === "none" || validToolNames.includes(tool);

  return {
    valid: isValid,
    thinking: parsed.thinking || "",
    tool: isValid ? tool : "none",
    parameters: typeof parsed.parameters === "object" && parsed.parameters !== null ? parsed.parameters : {},
    expected_outcome: parsed.expected_outcome || "",
    _fallback: !isValid,
    _originalTool: isValid ? undefined : tool,
  };
}

/**
 * Parse a run summary response.
 *
 * @param {string} raw - raw LLM output
 * @returns {object} - validated summary
 */
function parseRunSummaryResponse(raw) {
  const parsed = parseJSON(raw);

  if (!parsed) {
    return {
      valid: false,
      summary: "Agent run completed.",
      key_actions_taken: [],
      remaining_issues: [],
      manual_recommendations: [],
      _fallback: true,
    };
  }

  return {
    valid: true,
    summary: parsed.summary || "Agent run completed.",
    key_actions_taken: Array.isArray(parsed.key_actions_taken) ? parsed.key_actions_taken : [],
    remaining_issues: Array.isArray(parsed.remaining_issues) ? parsed.remaining_issues : [],
    manual_recommendations: Array.isArray(parsed.manual_recommendations) ? parsed.manual_recommendations : [],
    _fallback: false,
  };
}

module.exports = {
  parseJSON,
  parseStrategyResponse,
  parseFailureAnalysisResponse,
  parseToolCallResponse,
  parseRunSummaryResponse,
};
