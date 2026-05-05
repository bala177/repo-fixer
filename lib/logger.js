/**
 * Enterprise-grade structured logging with Winston
 * - Structured JSON logs for ELK/DataDog/CloudWatch
 * - Trace ID propagation for distributed tracing
 * - Multiple transports (console, file, optional cloud)
 * - Log levels: DEBUG, INFO, WARN, ERROR
 * - No breaking changes to current code
 */

const winston = require("winston");
const path = require("path");

// Check if winston is installed, fallback to console if not
let logger;

try {
  const logDir = path.join(process.cwd(), "logs");
  const fs = require("fs");

  // Ensure logs directory exists
  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }

  // Create logger with Winston
  logger = winston.createLogger({
    level: process.env.LOG_LEVEL || "info",
    format: winston.format.combine(winston.format.timestamp({ format: "YYYY-MM-DD HH:mm:ss" }), winston.format.errors({ stack: true }), winston.format.json()),
    defaultMeta: {
      service: "repo-fixer-agent",
      env: process.env.NODE_ENV || "development",
      version: process.env.AGENT_VERSION || "2.0.0",
    },
    transports: [
      // Console transport (always)
      new winston.transports.Console({
        format: winston.format.combine(
          winston.format.colorize(),
          winston.format.printf(({ timestamp, level, message, traceId, ...meta }) => {
            const trace = traceId ? ` [${traceId}]` : "";
            const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : "";
            return `${timestamp} [${level}]${trace} ${message}${metaStr}`;
          }),
        ),
      }),

      // File transport - all logs
      new winston.transports.File({
        filename: path.join(logDir, "combined.log"),
        maxsize: 10485760, // 10MB
        maxFiles: 5,
      }),

      // File transport - errors only
      new winston.transports.File({
        filename: path.join(logDir, "error.log"),
        level: "error",
        maxsize: 10485760,
        maxFiles: 5,
      }),
    ],
  });
} catch (err) {
  // Fallback if winston not installed
  console.warn("Winston not available, using console logger");
  logger = {
    info: (msg, meta) => console.log(`[INFO] ${msg}`, meta),
    warn: (msg, meta) => console.warn(`[WARN] ${msg}`, meta),
    error: (msg, meta) => console.error(`[ERROR] ${msg}`, meta),
    debug: (msg, meta) => console.debug(`[DEBUG] ${msg}`, meta),
  };
}

/**
 * Create a logger instance with trace ID and context
 * @param {string} traceId - Unique trace ID for operation correlation
 * @param {object} context - Additional context metadata
 * @returns {object} Logger instance
 */
function createLogger(traceId, context = {}) {
  return {
    info: (message, meta = {}) => {
      logger.info(message, { traceId, ...context, ...meta });
    },
    warn: (message, meta = {}) => {
      logger.warn(message, { traceId, ...context, ...meta });
    },
    error: (message, meta = {}) => {
      logger.error(message, { traceId, ...context, ...meta });
    },
    debug: (message, meta = {}) => {
      logger.debug(message, { traceId, ...context, ...meta });
    },
  };
}

module.exports = {
  logger,
  createLogger,
};
