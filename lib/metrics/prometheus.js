/**
 * Prometheus Metrics Exporter
 * - Express endpoint for /metrics
 * - Standard Prometheus format
 * - Real-time metrics export
 */

/**
 * Create Prometheus metrics middleware
 * @param {object} metricsCollector - Metrics collector instance
 * @returns {function} Express middleware
 */
function createPrometheusMiddleware(metricsCollector) {
  return (req, res) => {
    const prometheusFormat = metricsCollector.getPrometheusFormat();
    res.set("Content-Type", "text/plain; version=0.0.4");
    res.send(prometheusFormat);
  };
}

/**
 * Create Grafana dashboard JSON
 * @returns {object} Grafana dashboard config
 */
function createGrafanaDashboard() {
  return {
    dashboard: {
      title: "npm Vulnerability Fixer - Metrics",
      tags: ["agent", "npm", "vulnerabilities"],
      timezone: "browser",
      panels: [
        {
          id: 1,
          title: "Tool Success Rate",
          targets: [
            {
              expr: "tool_success_rate",
              legendFormat: "{{ tool }}",
            },
          ],
          type: "graph",
          gridPos: { h: 8, w: 12, x: 0, y: 0 },
        },
        {
          id: 2,
          title: "Tool Execution Time (ms)",
          targets: [
            {
              expr: "tool_duration_ms",
              legendFormat: "{{ tool }}",
            },
          ],
          type: "graph",
          gridPos: { h: 8, w: 12, x: 12, y: 0 },
        },
        {
          id: 3,
          title: "Error Rate by Type",
          targets: [
            {
              expr: "increase(errors[5m])",
              legendFormat: "{{ code }}",
            },
          ],
          type: "graph",
          gridPos: { h: 8, w: 12, x: 0, y: 8 },
        },
        {
          id: 4,
          title: "Cache Hit Rate",
          targets: [
            {
              expr: "cache_hit_rate",
            },
          ],
          type: "stat",
          gridPos: { h: 8, w: 12, x: 12, y: 8 },
        },
        {
          id: 5,
          title: "Agent Iterations",
          targets: [
            {
              expr: "agent_iterations_total",
            },
          ],
          type: "graph",
          gridPos: { h: 8, w: 12, x: 0, y: 16 },
        },
        {
          id: 6,
          title: "Uptime %",
          targets: [
            {
              expr: "agent_uptime_percent",
            },
          ],
          type: "stat",
          thresholds: {
            mode: "absolute",
            steps: [
              { color: "red", value: 85 },
              { color: "yellow", value: 92 },
              { color: "green", value: 97 },
            ],
          },
          gridPos: { h: 8, w: 12, x: 12, y: 16 },
        },
      ],
      refresh: "10s",
      schemaVersion: 27,
      version: 1,
    },
  };
}

module.exports = {
  createPrometheusMiddleware,
  createGrafanaDashboard,
};
