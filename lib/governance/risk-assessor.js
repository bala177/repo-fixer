/**
 * Risk Assessment Engine
 * - Score operations by risk level
 * - Policy enforcement
 * - Approval workflow support
 */

const { createLogger } = require("../logger");

const RISK_LEVELS = {
  SAFE: "SAFE", // Score 1-3
  LOW: "LOW", // Score 4-5
  MEDIUM: "MEDIUM", // Score 6-7
  HIGH: "HIGH", // Score 8-9
  CRITICAL: "CRITICAL", // Score 10
};

/**
 * Create risk assessor
 * @param {object} options
 * @param {string} options.traceId - Trace ID
 * @returns {object} Risk assessor instance
 */
function createRiskAssessor(options = {}) {
  const { traceId = "risk-" + Date.now() } = options;
  const logger = createLogger(traceId);

  // Risk policies
  const policies = new Map();
  const blockedPackages = new Set();

  /**
   * Register policy
   * @param {object} policy
   * @param {string} policy.name - Policy name
   * @param {function} policy.evaluate - Evaluation function
   * @param {string} policy.severity - CRITICAL, HIGH, MEDIUM
   */
  function registerPolicy(policy) {
    const { name, evaluate, severity } = policy;
    policies.set(name, { evaluate, severity });
    logger.info(`Risk policy registered: ${name}`, { name, severity });
  }

  /**
   * Assess risk of operation
   * @param {object} operation
   * @param {string} operation.type - npm_install, npm_fix, etc.
   * @param {string} operation.package - Package name (if applicable)
   * @param {string} operation.version - Version being installed
   * @param {object} operation.context - Additional context
   * @returns {object} Risk assessment result
   */
  function assessRisk(operation) {
    const { type, package: pkg, version, context = {} } = operation;
    let riskScore = 0;
    const violations = [];
    const warnings = [];

    // Check blocked packages
    if (pkg && blockedPackages.has(pkg)) {
      violations.push({
        policy: "blocked_package",
        severity: "CRITICAL",
        message: `Package "${pkg}" is blocked`,
      });
      riskScore = 10;
    }

    // Evaluate policies
    for (const [name, policy] of policies) {
      try {
        const result = policy.evaluate(operation);
        if (!result.passed) {
          if (result.severity === "CRITICAL") {
            violations.push({
              policy: name,
              severity: "CRITICAL",
              message: result.message,
            });
            riskScore = Math.max(riskScore, 10);
          } else {
            warnings.push({
              policy: name,
              severity: result.severity || "MEDIUM",
              message: result.message,
            });
            riskScore = Math.max(riskScore, result.score || 5);
          }
        }
      } catch (e) {
        logger.error(`Policy evaluation failed: ${name}`, { error: e.message });
      }
    }

    // Additional risk factors
    riskScore = Math.max(riskScore, calculateIntrinsicRisk(type, pkg, version));

    const riskLevel = getRiskLevel(riskScore);

    const assessment = {
      operation: type,
      package: pkg,
      version,
      riskScore: Math.min(riskScore, 10),
      riskLevel,
      requiresApproval: riskLevel === RISK_LEVELS.HIGH || riskLevel === RISK_LEVELS.CRITICAL,
      violations,
      warnings,
      timestamp: new Date(),
    };

    logger.info(`Risk assessment: ${type} (${pkg}@${version})`, {
      type,
      package: pkg,
      version,
      riskScore: assessment.riskScore,
      riskLevel,
      requiresApproval: assessment.requiresApproval,
      violations: violations.length,
      warnings: warnings.length,
    });

    return assessment;
  }

  /**
   * Calculate intrinsic risk based on operation type
   * @param {string} type - Operation type
   * @param {string} pkg - Package name
   * @param {string} version - Version
   * @returns {number} Risk score (0-10)
   */
  function calculateIntrinsicRisk(type, pkg, version) {
    let score = 0;

    // Base risk by operation type
    const typeRisks = {
      npm_install_package: 3, // Medium risk: installs package
      npm_fix: 2, // Lower risk: uses npm audit fix
      npm_install: 3, // Medium risk: full install
      add_override: 4, // Higher risk: forces version
      npm_audit: 1, // Very low: read-only
    };

    score += typeRisks[type] || 2;

    // Additional risk: unknown packages
    if (pkg && !isKnownPackage(pkg)) {
      score += 2;
    }

    // Additional risk: major version jump
    if (version && version.includes("0.")) {
      score += 1; // Pre-release risk
    }

    return Math.min(score, 9);
  }

  /**
   * Check if package is known (has high download count, etc.)
   * @param {string} pkg - Package name
   * @returns {boolean} True if known/trusted
   */
  function isKnownPackage(pkg) {
    // In production, this would query npm registry
    const trustedPackages = ["lodash", "express", "react", "vue", "angular", "typescript", "webpack", "babel", "jest", "mocha"];
    return trustedPackages.includes(pkg);
  }

  /**
   * Get risk level from score
   * @param {number} score - Risk score (0-10)
   * @returns {string} Risk level
   */
  function getRiskLevel(score) {
    if (score <= 2) return RISK_LEVELS.SAFE;
    if (score <= 4) return RISK_LEVELS.LOW;
    if (score <= 6) return RISK_LEVELS.MEDIUM;
    if (score <= 8) return RISK_LEVELS.HIGH;
    return RISK_LEVELS.CRITICAL;
  }

  /**
   * Block package
   * @param {string} pkg - Package to block
   * @param {string} reason - Why it's blocked
   */
  function blockPackage(pkg, reason) {
    blockedPackages.add(pkg);
    logger.warn(`Package blocked: ${pkg} (${reason})`, { pkg, reason });
  }

  /**
   * Unblock package
   * @param {string} pkg - Package to unblock
   */
  function unblockPackage(pkg) {
    blockedPackages.delete(pkg);
    logger.info(`Package unblocked: ${pkg}`, { pkg });
  }

  /**
   * Get all policies
   * @returns {object} Policies map
   */
  function getPolicies() {
    return Object.fromEntries(policies);
  }

  /**
   * Get blocked packages
   * @returns {array} Blocked package names
   */
  function getBlockedPackages() {
    return Array.from(blockedPackages);
  }

  return {
    assessRisk,
    registerPolicy,
    blockPackage,
    unblockPackage,
    getPolicies,
    getBlockedPackages,
    RISK_LEVELS,
  };
}

module.exports = {
  createRiskAssessor,
  RISK_LEVELS,
};
