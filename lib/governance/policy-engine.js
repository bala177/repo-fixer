/**
 * Policy Engine - Governance & Decision Making
 * - Define policies for agent behavior
 * - Evaluate policies before operations
 * - Approval workflow support
 */

const { createLogger } = require("../logger");

const POLICY_ACTIONS = {
  ALLOW: "ALLOW",
  REQUIRE_APPROVAL: "REQUIRE_APPROVAL",
  DENY: "DENY",
  WARN: "WARN",
};

/**
 * Create policy engine
 * @param {object} options
 * @param {string} options.traceId - Trace ID
 * @returns {object} Policy engine instance
 */
function createPolicyEngine(options = {}) {
  const { traceId = "policy-" + Date.now() } = options;
  const logger = createLogger(traceId);

  const policies = new Map();
  const approvalQueue = [];

  /**
   * Create and register policy
   * @param {object} policyDef
   * @param {string} policyDef.name - Policy name
   * @param {string} policyDef.description - Description
   * @param {function} policyDef.evaluate - Evaluation function
   * @param {array} policyDef.conditions - Conditions to check
   * @param {string} policyDef.action - Action if violated (ALLOW, REQUIRE_APPROVAL, DENY, WARN)
   * @param {number} policyDef.priority - Priority (0 = highest)
   */
  function registerPolicy(policyDef) {
    const { name, description, evaluate, conditions = [], action = POLICY_ACTIONS.WARN, priority = 10 } = policyDef;

    policies.set(name, {
      name,
      description,
      evaluate,
      conditions,
      action,
      priority,
      enabled: true,
      violations: 0,
      lastViolation: null,
    });

    logger.info(`Policy registered: ${name}`, {
      name,
      action,
      priority,
      conditions: conditions.length,
    });
  }

  /**
   * Evaluate all policies for operation
   * @param {object} operation
   * @param {string} operation.type - Operation type
   * @param {object} operation.data - Operation data
   * @returns {object} Policy evaluation result
   */
  function evaluatePolicies(operation) {
    const { type, data = {} } = operation;
    const results = [];
    let finalAction = POLICY_ACTIONS.ALLOW;
    const violations = [];

    // Sort policies by priority
    const sortedPolicies = Array.from(policies.values()).sort((a, b) => a.priority - b.priority);

    for (const policy of sortedPolicies) {
      if (!policy.enabled) continue;

      try {
        const result = policy.evaluate({
          operation: type,
          data,
        });

        results.push({
          policy: policy.name,
          passed: result.passed,
          message: result.message,
          action: policy.action,
        });

        if (!result.passed) {
          violations.push({
            policy: policy.name,
            description: policy.description,
            action: policy.action,
            message: result.message,
          });

          // Update final action (higher priority = more restrictive)
          if (policy.action === POLICY_ACTIONS.DENY || (policy.action === POLICY_ACTIONS.REQUIRE_APPROVAL && finalAction !== POLICY_ACTIONS.DENY)) {
            finalAction = policy.action;
          }

          // Record violation
          policy.violations++;
          policy.lastViolation = new Date();
        }
      } catch (e) {
        logger.error(`Policy evaluation error: ${policy.name}`, { error: e.message });
        violations.push({
          policy: policy.name,
          action: POLICY_ACTIONS.WARN,
          message: `Evaluation error: ${e.message}`,
        });
      }
    }

    const evaluation = {
      operation: type,
      timestamp: new Date(),
      finalAction,
      violations: violations.length,
      results,
      requiresApproval: finalAction === POLICY_ACTIONS.REQUIRE_APPROVAL,
      isAllowed: finalAction !== POLICY_ACTIONS.DENY,
      violationDetails: violations,
    };

    logger.info(`Policy evaluation: ${type}`, {
      operation: type,
      action: finalAction,
      violations: violations.length,
    });

    return evaluation;
  }

  /**
   * Request approval for operation
   * @param {object} request
   * @param {string} request.operation - Operation type
   * @param {object} request.data - Operation data
   * @param {string} request.reason - Reason for approval needed
   * @param {string} request.requestedBy - User requesting approval
   * @returns {string} Approval request ID
   */
  function requestApproval(request) {
    const { operation, data = {}, reason, requestedBy = "system" } = request;

    const approvalRequest = {
      id: "apr-" + Date.now() + "-" + Math.random().toString(36).slice(2, 9),
      operation,
      data,
      reason,
      requestedBy,
      createdAt: new Date(),
      status: "pending", // pending, approved, denied
      approvedBy: null,
      approvedAt: null,
      deniedReason: null,
    };

    approvalQueue.push(approvalRequest);

    logger.info(`Approval requested: ${operation}`, {
      operation,
      requestId: approvalRequest.id,
      requestedBy,
    });

    return approvalRequest.id;
  }

  /**
   * Approve pending request
   * @param {string} requestId - Approval request ID
   * @param {string} approvedBy - Approver name
   * @returns {boolean} Success
   */
  function approveRequest(requestId, approvedBy = "admin") {
    const request = approvalQueue.find((r) => r.id === requestId);
    if (!request) return false;

    request.status = "approved";
    request.approvedBy = approvedBy;
    request.approvedAt = new Date();

    logger.info(`Approval granted: ${requestId}`, {
      requestId,
      operation: request.operation,
      approvedBy,
    });

    return true;
  }

  /**
   * Deny approval request
   * @param {string} requestId - Approval request ID
   * @param {string} deniedReason - Reason for denial
   * @param {string} deniedBy - Admin name
   * @returns {boolean} Success
   */
  function denyRequest(requestId, deniedReason, deniedBy = "admin") {
    const request = approvalQueue.find((r) => r.id === requestId);
    if (!request) return false;

    request.status = "denied";
    request.deniedReason = deniedReason;
    request.approvedBy = deniedBy;

    logger.info(`Approval denied: ${requestId}`, {
      requestId,
      operation: request.operation,
      reason: deniedReason,
    });

    return true;
  }

  /**
   * Get pending approvals
   * @returns {array} Pending approval requests
   */
  function getPendingApprovals() {
    return approvalQueue.filter((r) => r.status === "pending");
  }

  /**
   * Get policy violations summary
   * @returns {object} Violations by policy
   */
  function getViolationsSummary() {
    const summary = {};

    for (const [name, policy] of policies) {
      if (policy.violations > 0) {
        summary[name] = {
          violations: policy.violations,
          lastViolation: policy.lastViolation,
        };
      }
    }

    return summary;
  }

  /**
   * Enable/disable policy
   * @param {string} name - Policy name
   * @param {boolean} enabled - Enable flag
   */
  function setPolicy(name, enabled) {
    if (policies.has(name)) {
      policies.get(name).enabled = enabled;
      logger.info(`Policy ${enabled ? "enabled" : "disabled"}: ${name}`, { name, enabled });
    }
  }

  return {
    registerPolicy,
    evaluatePolicies,
    requestApproval,
    approveRequest,
    denyRequest,
    getPendingApprovals,
    getViolationsSummary,
    setPolicy,
    POLICY_ACTIONS,
  };
}

module.exports = {
  createPolicyEngine,
  POLICY_ACTIONS,
};
