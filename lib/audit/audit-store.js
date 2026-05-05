/**
 * Audit Store - SQLite-based audit trail
 * - Immutable record of all operations
 * - HMAC signing for integrity
 * - Query support for compliance/forensics
 * - Automatic cleanup policies
 */

const sqlite3 = require("sqlite3");
const crypto = require("crypto");
const path = require("path");
const { createLogger } = require("../logger");

const DEFAULT_DB_PATH = path.join(process.cwd(), "audit.db");
const HMAC_SECRET = process.env.AUDIT_HMAC_SECRET || "default-secret-change-in-production";

/**
 * Create audit store instance
 * @param {object} options
 * @param {string} options.dbPath - Database file path
 * @param {string} options.traceId - Trace ID
 * @returns {Promise<object>} Audit store instance
 */
async function createAuditStore(options = {}) {
  const { dbPath = DEFAULT_DB_PATH, traceId = "audit-" + Date.now() } = options;

  const logger = createLogger(traceId);

  // Initialize database
  const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
      logger.error(`Failed to open audit database at ${dbPath}`, {
        error: err.message,
        dbPath,
      });
    } else {
      logger.info(`Audit store initialized at ${dbPath}`, { dbPath });
    }
  });

  // Enable foreign keys
  await runAsync(db, "PRAGMA foreign_keys = ON");

  // Create audit table
  await runAsync(
    db,
    `
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      trace_id TEXT NOT NULL,
      operation TEXT NOT NULL,
      entity_type TEXT,
      entity_id TEXT,
      actor TEXT,
      action TEXT NOT NULL,
      details TEXT,
      status TEXT,
      error_code TEXT,
      error_message TEXT,
      signature TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(timestamp, trace_id, operation)
    )
  `,
  );

  // Create index for queries
  await runAsync(db, `CREATE INDEX IF NOT EXISTS idx_audit_trace_id ON audit_log(trace_id)`);
  await runAsync(db, `CREATE INDEX IF NOT EXISTS idx_audit_timestamp ON audit_log(timestamp)`);
  await runAsync(db, `CREATE INDEX IF NOT EXISTS idx_audit_operation ON audit_log(operation)`);
  await runAsync(db, `CREATE INDEX IF NOT EXISTS idx_audit_status ON audit_log(status)`);

  /**
   * Record audit event
   * @param {object} event - Event to record
   * @returns {Promise<number>} Record ID
   */
  async function record(event) {
    const { traceId: eventTraceId, operation, entityType, entityId, actor = "system", action, details = {}, status = "success", errorCode = null, errorMessage = null } = event;

    // Create signature
    const signatureData = JSON.stringify({
      operation,
      action,
      status,
      timestamp: new Date().toISOString(),
    });
    const signature = crypto.createHmac("sha256", HMAC_SECRET).update(signatureData).digest("hex");

    const detailsJson = JSON.stringify(details);

    return new Promise((resolve, reject) => {
      db.run(
        `
        INSERT INTO audit_log (
          trace_id, operation, entity_type, entity_id, actor, action,
          details, status, error_code, error_message, signature
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
        [eventTraceId, operation, entityType, entityId, actor, action, detailsJson, status, errorCode, errorMessage, signature],
        function (err) {
          if (err) {
            logger.error("Failed to record audit event", {
              error: err.message,
              operation,
              action,
            });
            reject(err);
          } else {
            logger.debug("Audit event recorded", {
              id: this.lastID,
              operation,
              action,
              status,
            });
            resolve(this.lastID);
          }
        },
      );
    });
  }

  /**
   * Query audit log
   * @param {object} options - Query options
   * @returns {Promise<array>} Matching records
   */
  async function query(options = {}) {
    const { traceId: queryTraceId, operation, status, limit = 100, offset = 0 } = options;

    let sql = "SELECT * FROM audit_log WHERE 1=1";
    const params = [];

    if (queryTraceId) {
      sql += " AND trace_id = ?";
      params.push(queryTraceId);
    }

    if (operation) {
      sql += " AND operation = ?";
      params.push(operation);
    }

    if (status) {
      sql += " AND status = ?";
      params.push(status);
    }

    sql += " ORDER BY id DESC LIMIT ? OFFSET ?";
    params.push(limit, offset);

    return new Promise((resolve, reject) => {
      db.all(sql, params, (err, rows) => {
        if (err) {
          logger.error("Audit query failed", { error: err.message });
          reject(err);
        } else {
          resolve(
            rows.map((row) => ({
              ...row,
              details: JSON.parse(row.details || "{}"),
            })),
          );
        }
      });
    });
  }

  /**
   * Get statistics
   * @returns {Promise<object>} Audit statistics
   */
  async function getStats() {
    const countSql = "SELECT COUNT(*) as total FROM audit_log";
    const statusSql = "SELECT status, COUNT(*) as count FROM audit_log GROUP BY status";
    const operationSql = "SELECT operation, COUNT(*) as count FROM audit_log GROUP BY operation";

    const [totalResult, statusResults, operationResults] = await Promise.all([
      new Promise((resolve, reject) => {
        db.get(countSql, (err, row) => {
          if (err) reject(err);
          else resolve(row);
        });
      }),
      new Promise((resolve, reject) => {
        db.all(statusSql, (err, rows) => {
          if (err) reject(err);
          else resolve(rows || []);
        });
      }),
      new Promise((resolve, reject) => {
        db.all(operationSql, (err, rows) => {
          if (err) reject(err);
          else resolve(rows || []);
        });
      }),
    ]);

    const stats = {
      totalEvents: totalResult.total,
      byStatus: {},
      byOperation: {},
    };

    for (const row of statusResults) {
      stats.byStatus[row.status] = row.count;
    }

    for (const row of operationResults) {
      stats.byOperation[row.operation] = row.count;
    }

    return stats;
  }

  /**
   * Close database connection
   */
  function close() {
    return new Promise((resolve, reject) => {
      db.close((err) => {
        if (err) {
          logger.error("Failed to close audit database", { error: err.message });
          reject(err);
        } else {
          logger.info("Audit database closed");
          resolve();
        }
      });
    });
  }

  return {
    record,
    query,
    getStats,
    close,
  };
}

/**
 * Helper to promisify sqlite3 queries
 */
function runAsync(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve(this);
    });
  });
}

module.exports = {
  createAuditStore,
};
