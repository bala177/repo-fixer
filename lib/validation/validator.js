/**
 * Input Validator - Zod-like validation
 * - Validate package names
 * - Validate versions
 * - Validate operations
 * - Security-conscious validation
 */

const { createLogger } = require("../logger");

/**
 * Create validator instance
 * @param {object} options
 * @param {string} options.traceId - Trace ID
 * @returns {object} Validator instance
 */
function createValidator(options = {}) {
  const { traceId = "validator-" + Date.now() } = options;
  const logger = createLogger(traceId);

  /**
   * Validate package name
   * @param {string} name - Package name
   * @returns {object} { valid: bool, errors: array }
   */
  function validatePackageName(name) {
    const errors = [];

    if (!name || typeof name !== "string") {
      errors.push("Package name must be non-empty string");
      return { valid: false, errors };
    }

    if (name.length > 214) {
      errors.push("Package name must be 214 characters or less");
    }

    // Check for invalid characters
    if (!/^(@?[a-z0-9]([a-z0-9._-]*[a-z0-9])?|@[a-z0-9]([a-z0-9._-]*[a-z0-9])?\/[a-z0-9]([a-z0-9._-]*[a-z0-9])?)$/.test(name)) {
      errors.push("Package name contains invalid characters. Use lowercase, hyphens, dots, underscores");
    }

    // Check for dangerous patterns
    if (/^(eval|exec|child_process|require\(|import\(|\.\.\/|\.\.\\)/.test(name)) {
      errors.push("Package name matches dangerous pattern");
    }

    const valid = errors.length === 0;
    logger.debug(`Package name validation: ${name}`, { name, valid, errors });

    return { valid, errors };
  }

  /**
   * Validate version string
   * @param {string} version - Version string
   * @returns {object} { valid: bool, errors: array }
   */
  function validateVersion(version) {
    const errors = [];

    if (!version || typeof version !== "string") {
      errors.push("Version must be non-empty string");
      return { valid: false, errors };
    }

    // Basic semver check
    const semverRegex = /^(\d+\.)?(\d+\.)?(\*|\d+)(-[a-z0-9.-]+)?(\+[a-z0-9.-]+)?$/i;
    if (!semverRegex.test(version) && !version.startsWith("^") && !version.startsWith("~") && version !== "latest") {
      errors.push("Version must be valid semver format");
    }

    // Check length
    if (version.length > 256) {
      errors.push("Version string is too long (max 256 chars)");
    }

    // Check for code injection patterns
    if (/[;|&$(){}[\]`\n]/.test(version)) {
      errors.push("Version contains potentially dangerous characters");
    }

    const valid = errors.length === 0;
    logger.debug(`Version validation: ${version}`, { version, valid, errors });

    return { valid, errors };
  }

  /**
   * Validate operation parameters
   * @param {object} operation
   * @param {string} operation.type - Operation type
   * @param {object} operation.params - Operation params
   * @returns {object} { valid: bool, errors: array }
   */
  function validateOperation(operation) {
    const { type, params = {} } = operation;
    const errors = [];

    if (!type) {
      errors.push("Operation type is required");
      return { valid: false, errors };
    }

    // Type-specific validation
    switch (type) {
      case "npm_install_package":
        if (!params.package) errors.push("package parameter required");
        if (params.version && !validateVersion(params.version).valid) {
          errors.push("Invalid version string");
        }
        break;

      case "npm_audit":
      case "npm_fix":
        // No parameters required
        break;

      case "add_override":
        if (!params.package) errors.push("package parameter required");
        if (!params.version) errors.push("version parameter required");
        break;

      default:
        errors.push(`Unknown operation type: ${type}`);
    }

    const valid = errors.length === 0;
    logger.debug(`Operation validation: ${type}`, { type, valid, errors });

    return { valid, errors };
  }

  /**
   * Validate trace ID format
   * @param {string} traceId - Trace ID
   * @returns {object} { valid: bool, errors: array }
   */
  function validateTraceId(traceId) {
    const errors = [];

    if (!traceId || typeof traceId !== "string") {
      errors.push("Trace ID must be non-empty string");
      return { valid: false, errors };
    }

    // Check format: timestamp-random-counter
    if (!/^\d+-[a-f0-9]+-\d+$/.test(traceId) && traceId.length > 100) {
      // Allow custom formats but check length
      errors.push("Trace ID seems malformed");
    }

    const valid = errors.length === 0;
    return { valid, errors };
  }

  /**
   * Validate all input sanitized
   * @param {string} input - User input
   * @returns {object} { valid: bool, sanitized: string }
   */
  function sanitizeInput(input) {
    if (typeof input !== "string") return { valid: false, sanitized: "" };

    // Remove dangerous shell characters
    const sanitized = input.replace(/[;|&$(){}[\]`\n\r]/g, "").trim();

    const valid = sanitized.length > 0 && sanitized === input;

    return { valid, sanitized };
  }

  return {
    validatePackageName,
    validateVersion,
    validateOperation,
    validateTraceId,
    sanitizeInput,
  };
}

module.exports = {
  createValidator,
};
