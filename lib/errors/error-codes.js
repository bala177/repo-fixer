/**
 * Error Codes & Messages
 * - Structured error definitions
 * - Recovery guidance for each error
 * - User-friendly messages vs. technical details
 */

const ERROR_CODES = {
  // NPM Command Errors (E1xxx)
  NPM_AUDIT_FAILED: "E1001",
  NPM_AUDIT_TIMEOUT: "E1002",
  NPM_INSTALL_FAILED: "E1003",
  NPM_INSTALL_TIMEOUT: "E1004",
  NPM_FIX_FAILED: "E1005",
  NPM_OUTDATED_FAILED: "E1006",
  PACKAGE_JSON_INVALID: "E1007",
  PACKAGE_NOT_FOUND: "E1008",

  // Network Errors (E2xxx)
  NETWORK_TIMEOUT: "E2001",
  NETWORK_REFUSED: "E2002",
  NPM_REGISTRY_UNREACHABLE: "E2003",
  DNS_RESOLUTION_FAILED: "E2004",
  HOST_UNREACHABLE: "E2005",

  // Validation Errors (E3xxx)
  INVALID_PACKAGE_NAME: "E3001",
  INVALID_VERSION_STRING: "E3002",
  BLOCKED_PACKAGE: "E3003",
  MISSING_DEPENDENCY: "E3004",
  CIRCULAR_DEPENDENCY: "E3005",

  // Tool Errors (E4xxx)
  TOOL_TIMEOUT: "E4001",
  TOOL_BUDGET_EXCEEDED: "E4002",
  INVALID_TOOL_PARAMETERS: "E4003",
  TOOL_NOT_FOUND: "E4004",
  TOOL_EXECUTION_FAILED: "E4005",

  // LLM Errors (E5xxx)
  LLM_UNAVAILABLE: "E5001",
  LLM_TIMEOUT: "E5002",
  LLM_INVALID_RESPONSE: "E5003",
  LLM_RATE_LIMITED: "E5004",
  LLM_CONTEXT_OVERFLOW: "E5005",

  // Guardrail Violations (E6xxx)
  GUARDRAIL_BLOCKED: "E6001",
  SECURITY_CHECK_FAILED: "E6002",
  POLICY_VIOLATION: "E6003",

  // Operational Errors (E7xxx)
  CIRCUIT_BREAKER_OPEN: "E7001",
  OPERATION_CANCELLED: "E7002",
  MAX_RETRIES_EXCEEDED: "E7003",
  STATE_INCONSISTENCY: "E7004",
};

/**
 * Error message definitions with recovery guidance
 */
const ERROR_MESSAGES = {
  [ERROR_CODES.NPM_AUDIT_FAILED]: {
    userMessage: "Failed to scan project vulnerabilities",
    technicalDetails: "npm audit command failed",
    recovery: "Try running: npm audit --force or check your npm version (npm install -g npm@latest)",
    severity: "HIGH",
  },

  [ERROR_CODES.NPM_AUDIT_TIMEOUT]: {
    userMessage: "Vulnerability scan took too long",
    technicalDetails: "npm audit exceeded timeout",
    recovery: "Check npm registry status (npm-status.com) or run npm cache clean --force",
    severity: "MEDIUM",
  },

  [ERROR_CODES.NPM_INSTALL_FAILED]: {
    userMessage: "Failed to install dependencies",
    technicalDetails: "npm install command failed",
    recovery: "Try: npm ci (clean install) or delete node_modules and npm install",
    severity: "HIGH",
  },

  [ERROR_CODES.NPM_INSTALL_TIMEOUT]: {
    userMessage: "Dependency installation took too long",
    technicalDetails: "npm install exceeded timeout",
    recovery: "Check network connection and npm registry status",
    severity: "MEDIUM",
  },

  [ERROR_CODES.NPM_FIX_FAILED]: {
    userMessage: "Automatic vulnerability fix failed",
    technicalDetails: "npm audit fix failed",
    recovery: "Try manual fix: identify packages in npm audit output and update individually",
    severity: "HIGH",
  },

  [ERROR_CODES.NPM_REGISTRY_UNREACHABLE]: {
    userMessage: "Cannot reach npm package registry",
    technicalDetails: "npm registry connection failed",
    recovery: "Check network connection or switch npm registry: npm config set registry https://registry.npmjs.org/",
    severity: "CRITICAL",
  },

  [ERROR_CODES.NETWORK_TIMEOUT]: {
    userMessage: "Network request timed out",
    technicalDetails: "Operation exceeded timeout waiting for network response",
    recovery: "Check internet connection or increase timeout setting",
    severity: "MEDIUM",
  },

  [ERROR_CODES.INVALID_PACKAGE_NAME]: {
    userMessage: "Invalid package name provided",
    technicalDetails: "Package name contains invalid characters or format",
    recovery: "Verify package name matches npm naming rules (lowercase, hyphens allowed)",
    severity: "LOW",
  },

  [ERROR_CODES.BLOCKED_PACKAGE]: {
    userMessage: "Package is blocked for security reasons",
    technicalDetails: "Package matches security blocklist",
    recovery: "This package is not allowed. Use a safe alternative.",
    severity: "CRITICAL",
  },

  [ERROR_CODES.TOOL_TIMEOUT]: {
    userMessage: "Tool execution took too long",
    technicalDetails: "Tool did not complete within timeout period",
    recovery: "Try again or check system resources",
    severity: "MEDIUM",
  },

  [ERROR_CODES.TOOL_BUDGET_EXCEEDED]: {
    userMessage: "Exceeded maximum tool calls for this operation",
    technicalDetails: "Reached tool call budget limit",
    recovery: "Operation was stopped to prevent runaway execution. Check logs for details.",
    severity: "HIGH",
  },

  [ERROR_CODES.LLM_UNAVAILABLE]: {
    userMessage: "Decision engine unavailable",
    technicalDetails: "LLM service is offline or unreachable",
    recovery: "Check if Ollama service is running: ollama serve or restart the service",
    severity: "CRITICAL",
  },

  [ERROR_CODES.LLM_TIMEOUT]: {
    userMessage: "Decision engine took too long to respond",
    technicalDetails: "LLM request exceeded timeout",
    recovery: "Try again or reduce context size. Check LLM service performance.",
    severity: "MEDIUM",
  },

  [ERROR_CODES.CIRCUIT_BREAKER_OPEN]: {
    userMessage: "Service is currently unavailable (circuit breaker open)",
    technicalDetails: "Too many failures detected, circuit breaker is protecting the system",
    recovery: "Wait a moment and try again after the service recovers",
    severity: "HIGH",
  },

  [ERROR_CODES.MAX_RETRIES_EXCEEDED]: {
    userMessage: "Operation failed after maximum retry attempts",
    technicalDetails: "All retry attempts exhausted",
    recovery: "Check system logs, verify configuration, and try again",
    severity: "HIGH",
  },
};

/**
 * Create error with code and context
 * @param {string} code - Error code
 * @param {object} context - Additional context
 * @returns {Error} Error object with metadata
 */
function createError(code, context = {}) {
  const definition = ERROR_MESSAGES[code] || {
    userMessage: "Unknown error occurred",
    technicalDetails: "No error definition found",
    recovery: "Check logs and try again",
    severity: "UNKNOWN",
  };

  const error = new Error(definition.userMessage);
  error.code = code;
  error.userMessage = definition.userMessage;
  error.technicalDetails = definition.technicalDetails;
  error.recovery = definition.recovery;
  error.severity = definition.severity;
  error.context = context;
  error.timestamp = new Date();

  return error;
}

/**
 * Get error details for logging
 * @param {Error} error - Error object
 * @returns {object} Error details
 */
function getErrorDetails(error) {
  return {
    code: error.code || "UNKNOWN",
    userMessage: error.userMessage || error.message,
    technicalDetails: error.technicalDetails || error.message,
    recovery: error.recovery || "No recovery guidance available",
    severity: error.severity || "UNKNOWN",
    context: error.context || {},
    timestamp: error.timestamp || new Date(),
    stack: error.stack,
  };
}

/**
 * Format error for user display
 * @param {Error} error - Error object
 * @returns {string} Formatted message
 */
function formatErrorForUser(error) {
  const details = getErrorDetails(error);

  let message = `❌ ${details.userMessage}`;

  if (details.recovery && details.recovery !== "No recovery guidance available") {
    message += `\n\n💡 Try this: ${details.recovery}`;
  }

  if (details.code && details.code !== "UNKNOWN") {
    message += `\n\n📋 Error Code: ${details.code}`;
  }

  return message;
}

module.exports = {
  ERROR_CODES,
  ERROR_MESSAGES,
  createError,
  getErrorDetails,
  formatErrorForUser,
};
