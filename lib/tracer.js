/**
 * Distributed Tracing System
 * - Generate unique trace IDs for operation correlation
 * - Propagate trace IDs across async operations
 * - Enable end-to-end visibility
 */

const crypto = require("crypto");

/**
 * Generate a unique trace ID
 * Format: timestamp-randomstring-counter
 * Example: 1708395600000-a1b2c3d4-0001
 * @returns {string} Unique trace ID
 */
function generateTraceId() {
  const timestamp = Date.now();
  const random = crypto.randomBytes(4).toString("hex").substring(0, 8);
  const counter = Math.floor(Math.random() * 10000)
    .toString()
    .padStart(4, "0");
  return `${timestamp}-${random}-${counter}`;
}

/**
 * Create a trace context for distributed tracing
 * @param {string} parentTraceId - Parent trace ID (optional)
 * @param {object} metadata - Additional metadata
 * @returns {object} Trace context
 */
function createTraceContext(parentTraceId = null, metadata = {}) {
  return {
    traceId: parentTraceId || generateTraceId(),
    startTime: Date.now(),
    spans: [],
    metadata,
  };
}

/**
 * Create a span within a trace
 * @param {object} context - Trace context
 * @param {string} spanName - Span name (operation name)
 * @param {string} spanId - Optional custom span ID
 * @returns {object} Span object
 */
function createSpan(context, spanName, spanId = null) {
  const span = {
    spanId: spanId || crypto.randomBytes(4).toString("hex"),
    spanName,
    traceId: context.traceId,
    startTime: Date.now(),
    duration: null,
    status: "RUNNING",
    events: [],
    attributes: {},
  };

  context.spans.push(span);
  return span;
}

/**
 * End a span and record duration
 * @param {object} span - Span object
 * @param {string} status - Status: RUNNING, SUCCESS, ERROR
 * @param {object} attributes - Final attributes
 */
function endSpan(span, status = "SUCCESS", attributes = {}) {
  span.duration = Date.now() - span.startTime;
  span.status = status;
  span.attributes = { ...span.attributes, ...attributes };
}

/**
 * Add event to span
 * @param {object} span - Span object
 * @param {string} eventName - Event name
 * @param {object} eventData - Event data
 */
function addSpanEvent(span, eventName, eventData = {}) {
  span.events.push({
    name: eventName,
    timestamp: Date.now(),
    data: eventData,
  });
}

/**
 * Export trace for observability platforms
 * @param {object} context - Trace context
 * @returns {object} Trace data ready for export
 */
function exportTrace(context) {
  return {
    traceId: context.traceId,
    totalDuration: Date.now() - context.startTime,
    spanCount: context.spans.length,
    spans: context.spans.map((span) => ({
      ...span,
      startTimeMs: span.startTime,
      durationMs: span.duration,
    })),
    metadata: context.metadata,
  };
}

module.exports = {
  generateTraceId,
  createTraceContext,
  createSpan,
  endSpan,
  addSpanEvent,
  exportTrace,
};
