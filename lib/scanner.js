const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const SEVERITY_ORDER = { critical: 0, high: 1, moderate: 2, low: 3, info: 4 };

/* ================================================================== */
/*  OWASP Top 10 (2021) — CWE Mapping, Compliance & CVSS Utilities    */
/* ================================================================== */

const OWASP_CATEGORIES = [
  { id: "A01", name: "Broken Access Control", icon: "🔓", color: "#ef4444" },
  { id: "A02", name: "Cryptographic Failures", icon: "🔐", color: "#f97316" },
  { id: "A03", name: "Injection", icon: "💉", color: "#ef4444" },
  { id: "A04", name: "Insecure Design", icon: "🏗", color: "#f97316" },
  { id: "A05", name: "Security Misconfiguration", icon: "⚙", color: "#eab308" },
  { id: "A06", name: "Vulnerable & Outdated Components", icon: "📦", color: "#eab308" },
  { id: "A07", name: "Identification & Authentication Failures", icon: "🪪", color: "#f97316" },
  { id: "A08", name: "Software & Data Integrity Failures", icon: "🛡", color: "#ef4444" },
  { id: "A09", name: "Security Logging & Monitoring", icon: "📋", color: "#3b82f6" },
  { id: "A10", name: "Server-Side Request Forgery", icon: "🌐", color: "#ef4444" },
];

const CWE_TO_OWASP = {
  // A01: Broken Access Control
  "CWE-22": "A01",
  "CWE-59": "A01",
  "CWE-200": "A01",
  "CWE-201": "A01",
  "CWE-264": "A01",
  "CWE-275": "A01",
  "CWE-276": "A01",
  "CWE-284": "A01",
  "CWE-285": "A01",
  "CWE-352": "A01",
  "CWE-359": "A01",
  "CWE-377": "A01",
  "CWE-402": "A01",
  "CWE-425": "A01",
  "CWE-441": "A01",
  "CWE-497": "A01",
  "CWE-538": "A01",
  "CWE-540": "A01",
  "CWE-548": "A01",
  "CWE-552": "A01",
  "CWE-566": "A01",
  "CWE-601": "A01",
  "CWE-639": "A01",
  "CWE-651": "A01",
  "CWE-668": "A01",
  "CWE-706": "A01",
  "CWE-862": "A01",
  "CWE-863": "A01",
  "CWE-922": "A01",
  "CWE-1275": "A01",
  // A02: Cryptographic Failures
  "CWE-261": "A02",
  "CWE-296": "A02",
  "CWE-310": "A02",
  "CWE-319": "A02",
  "CWE-321": "A02",
  "CWE-325": "A02",
  "CWE-326": "A02",
  "CWE-327": "A02",
  "CWE-328": "A02",
  "CWE-330": "A02",
  "CWE-331": "A02",
  "CWE-335": "A02",
  "CWE-338": "A02",
  "CWE-347": "A02",
  "CWE-523": "A02",
  "CWE-757": "A02",
  "CWE-759": "A02",
  "CWE-760": "A02",
  "CWE-780": "A02",
  "CWE-916": "A02",
  // A03: Injection
  "CWE-20": "A03",
  "CWE-74": "A03",
  "CWE-77": "A03",
  "CWE-78": "A03",
  "CWE-79": "A03",
  "CWE-80": "A03",
  "CWE-83": "A03",
  "CWE-87": "A03",
  "CWE-88": "A03",
  "CWE-89": "A03",
  "CWE-90": "A03",
  "CWE-94": "A03",
  "CWE-95": "A03",
  "CWE-96": "A03",
  "CWE-98": "A03",
  "CWE-113": "A03",
  "CWE-116": "A03",
  "CWE-138": "A03",
  "CWE-184": "A03",
  "CWE-470": "A03",
  "CWE-564": "A03",
  "CWE-643": "A03",
  "CWE-917": "A03",
  "CWE-1336": "A03",
  // A04: Insecure Design
  "CWE-73": "A04",
  "CWE-183": "A04",
  "CWE-209": "A04",
  "CWE-256": "A04",
  "CWE-266": "A04",
  "CWE-269": "A04",
  "CWE-280": "A04",
  "CWE-311": "A04",
  "CWE-312": "A04",
  "CWE-316": "A04",
  "CWE-419": "A04",
  "CWE-434": "A04",
  "CWE-444": "A04",
  "CWE-522": "A04",
  "CWE-539": "A04",
  "CWE-598": "A04",
  "CWE-602": "A04",
  "CWE-642": "A04",
  "CWE-646": "A04",
  "CWE-656": "A04",
  "CWE-799": "A04",
  "CWE-840": "A04",
  "CWE-1021": "A04",
  "CWE-1173": "A04",
  // A05: Security Misconfiguration
  "CWE-2": "A05",
  "CWE-11": "A05",
  "CWE-13": "A05",
  "CWE-15": "A05",
  "CWE-16": "A05",
  "CWE-260": "A05",
  "CWE-315": "A05",
  "CWE-520": "A05",
  "CWE-526": "A05",
  "CWE-537": "A05",
  "CWE-541": "A05",
  "CWE-547": "A05",
  "CWE-611": "A05",
  "CWE-614": "A05",
  "CWE-693": "A05",
  "CWE-756": "A05",
  "CWE-776": "A05",
  "CWE-942": "A05",
  "CWE-1004": "A05",
  "CWE-1174": "A05",
  // A06: Vulnerable & Outdated Components
  "CWE-400": "A06",
  "CWE-937": "A06",
  "CWE-1035": "A06",
  "CWE-1050": "A06",
  "CWE-1104": "A06",
  "CWE-1333": "A06",
  // A07: Identification & Authentication Failures
  "CWE-255": "A07",
  "CWE-259": "A07",
  "CWE-287": "A07",
  "CWE-288": "A07",
  "CWE-290": "A07",
  "CWE-294": "A07",
  "CWE-295": "A07",
  "CWE-297": "A07",
  "CWE-300": "A07",
  "CWE-302": "A07",
  "CWE-304": "A07",
  "CWE-306": "A07",
  "CWE-307": "A07",
  "CWE-346": "A07",
  "CWE-384": "A07",
  "CWE-521": "A07",
  "CWE-613": "A07",
  "CWE-620": "A07",
  "CWE-640": "A07",
  "CWE-798": "A07",
  "CWE-940": "A07",
  "CWE-1216": "A07",
  // A08: Software & Data Integrity Failures
  "CWE-345": "A08",
  "CWE-353": "A08",
  "CWE-426": "A08",
  "CWE-494": "A08",
  "CWE-502": "A08",
  "CWE-565": "A08",
  "CWE-784": "A08",
  "CWE-829": "A08",
  "CWE-830": "A08",
  "CWE-915": "A08",
  "CWE-1321": "A08",
  // A09: Security Logging & Monitoring
  "CWE-117": "A09",
  "CWE-223": "A09",
  "CWE-532": "A09",
  "CWE-778": "A09",
  // A10: Server-Side Request Forgery
  "CWE-918": "A10",
};

const COMPLIANCE_FRAMEWORKS = {
  "PCI-DSS": {
    name: "PCI-DSS v4.0",
    icon: "💳",
    color: "#3b82f6",
    owaspIds: ["A01", "A02", "A03", "A05", "A06", "A07", "A08", "A09", "A10"],
    controls: {
      A01: "Req 7 — Restrict Access to System Components",
      A02: "Req 4 — Protect Cardholder Data in Transit",
      A03: "Req 6.3 — Injection Prevention",
      A05: "Req 6.4 — Common Software Attack Protection",
      A06: "Req 6.3 — Vulnerability Management",
      A07: "Req 8 — Identity & Authentication Management",
      A08: "Req 6.2 — Bespoke & Custom Software Security",
      A09: "Req 10 — Log & Monitor All Access",
      A10: "Req 6.3 — SSRF Protection",
    },
  },
  SOC2: {
    name: "SOC 2 Type II",
    icon: "🏛",
    color: "#8b5cf6",
    owaspIds: ["A01", "A02", "A03", "A05", "A06", "A07", "A08", "A09"],
    controls: {
      A01: "CC6.1 — Logical & Physical Access Controls",
      A02: "CC6.7 — Data Encryption in Transit & at Rest",
      A03: "CC7.1 — Vulnerability & Misconfiguration Detection",
      A05: "CC6.6 — Security Configuration Standards",
      A06: "CC7.1 — Component Risk Management",
      A07: "CC6.2 — User Identity & Authentication",
      A08: "CC9.2 — Third-Party Component Risk",
      A09: "CC7.2 — Anomaly & Security Event Monitoring",
    },
  },
  NIST: {
    name: "NIST CSF 2.0",
    icon: "🏛",
    color: "#22c55e",
    owaspIds: ["A01", "A02", "A03", "A04", "A05", "A06", "A07", "A08", "A09", "A10"],
    controls: {
      A01: "PR.AC — Identity Management & Access Control",
      A02: "PR.DS — Data Security (Encryption)",
      A03: "PR.DS-1 — Data-at-Rest Protection",
      A04: "ID.RA — Risk Assessment Process",
      A05: "PR.IP — Security Baseline Configurations",
      A06: "ID.RA-1 — Asset Vulnerability Identification",
      A07: "PR.AC-1 — Identities & Credentials Management",
      A08: "PR.DS-6 — Integrity Checking Mechanisms",
      A09: "DE.CM — Continuous Security Monitoring",
      A10: "PR.DS-5 — Protection Against Data Leaks",
    },
  },
  ISO27001: {
    name: "ISO 27001:2022",
    icon: "📜",
    color: "#f59e0b",
    owaspIds: ["A01", "A02", "A03", "A05", "A06", "A07", "A08", "A09", "A10"],
    controls: {
      A01: "A.9 — Access Control Policy",
      A02: "A.10 — Cryptography Controls",
      A03: "A.14 — System Development Security",
      A05: "A.12 — Operations Security",
      A06: "A.12.6 — Technical Vulnerability Management",
      A07: "A.9.4 — Application Access Control",
      A08: "A.15 — Supplier Relationships",
      A09: "A.12.4 — Logging & Monitoring",
      A10: "A.13 — Communications Security",
    },
  },
};

/** Parse a CVSS v3.x vector string into labelled components. */
function parseCvssVector(vectorString) {
  if (!vectorString) return null;
  const labels = {
    AV: { N: "Network", A: "Adjacent", L: "Local", P: "Physical" },
    AC: { L: "Low", H: "High" },
    PR: { N: "None", L: "Low", H: "High" },
    UI: { N: "None", R: "Required" },
    S: { U: "Unchanged", C: "Changed" },
    C: { N: "None", L: "Low", H: "High" },
    I: { N: "None", L: "Low", H: "High" },
    A: { N: "None", L: "Low", H: "High" },
  };
  try {
    const parts = vectorString.replace(/^CVSS:\d+\.\d+\//, "").split("/");
    const map = {};
    for (const part of parts) {
      const [k, v] = part.split(":");
      map[k] = v;
    }
    return {
      attackVector: { code: map.AV, label: labels.AV[map.AV] || map.AV },
      attackComplexity: { code: map.AC, label: labels.AC[map.AC] || map.AC },
      privilegesRequired: { code: map.PR, label: labels.PR[map.PR] || map.PR },
      userInteraction: { code: map.UI, label: labels.UI[map.UI] || map.UI },
      scope: { code: map.S, label: labels.S[map.S] || map.S },
      confidentiality: { code: map.C, label: labels.C[map.C] || map.C },
      integrity: { code: map.I, label: labels.I[map.I] || map.I },
      availability: { code: map.A, label: labels.A[map.A] || map.A },
    };
  } catch {
    return null;
  }
}

class Scanner {
  constructor(opts = {}) {
    this.fs = opts.fs || fs;
    this.path = opts.path || path;
    this.spawnSync = opts.spawnSync || spawnSync;
  }

  /**
   * Run a full scan on a target directory.
   * Returns a structured report with audit + outdated data.
   */
  scan(targetPath) {
    const resolved = this.path.resolve(targetPath);

    if (!this.fs.existsSync(resolved)) {
      throw new Error(`Path does not exist: ${resolved}`);
    }
    const stat = this.fs.statSync(resolved);
    if (!stat.isDirectory()) {
      throw new Error(`Path is not a directory: ${resolved}`);
    }

    const target = this._getTargetInfo(resolved);
    const audit = this._runAudit(resolved);
    const outdated = this._runOutdated(resolved);
    const score = this.computeSecurityScore(audit, outdated);
    const owasp = this.computeOwaspImpact(audit.vulnerabilities || []);
    const supplyChain = this.computeSupplyChainRisk(audit.vulnerabilities || [], audit.dependencies || {});
    const compliance = this.computeCompliancePosture(owasp);
    const riskMatrix = this.computeRiskMatrix(audit.vulnerabilities || []);
    const licenses = this._runLicenseAudit(resolved);

    return {
      id: this._generateId(),
      timestamp: new Date().toISOString(),
      target,
      audit,
      outdated,
      score,
      owasp,
      supplyChain,
      compliance,
      riskMatrix,
      licenses,
    };
  }

  /**
   * Attempt to auto-fix vulnerabilities with npm audit fix.
   */
  fix(targetPath, force = false) {
    const resolved = this.path.resolve(targetPath);
    const args = ["audit", "fix"];
    if (force) args.push("--force");
    args.push("--json");

    const result = this.spawnSync("npm", args, {
      cwd: resolved,
      encoding: "utf8",
      maxBuffer: 50 * 1024 * 1024,
    });

    if (result.error) {
      return { success: false, error: result.error.message, output: "" };
    }

    return {
      success: result.status === 0,
      exitCode: result.status,
      output: result.stdout || "",
      stderr: result.stderr || "",
    };
  }

  /* ------------------------------------------------------------------ */
  /*  Report persistence                                                 */
  /* ------------------------------------------------------------------ */

  saveReport(report, reportsDir) {
    this.fs.mkdirSync(reportsDir, { recursive: true });

    const scanFile = this.path.join(reportsDir, `${report.id}.json`);
    const latestFile = this.path.join(reportsDir, "latest.json");

    const json = JSON.stringify(report, null, 2);
    this.fs.writeFileSync(scanFile, json, "utf8");
    this.fs.writeFileSync(latestFile, json, "utf8");
    return scanFile;
  }

  loadReports(reportsDir) {
    if (!this.fs.existsSync(reportsDir)) return [];

    return this.fs
      .readdirSync(reportsDir)
      .filter((f) => f.endsWith(".json") && f !== "latest.json" && f !== "audit.json")
      .sort()
      .reverse()
      .map((f) => {
        try {
          return JSON.parse(this.fs.readFileSync(this.path.join(reportsDir, f), "utf8"));
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  }

  loadReport(reportsDir, id) {
    const filePath = this.path.join(reportsDir, `${id}.json`);
    if (!this.fs.existsSync(filePath)) return null;
    try {
      return JSON.parse(this.fs.readFileSync(filePath, "utf8"));
    } catch {
      return null;
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Private helpers                                                    */
  /* ------------------------------------------------------------------ */

  _generateId() {
    return new Date().toISOString().replace(/[:.]/g, "-");
  }

  _getTargetInfo(targetPath) {
    const pkgPath = this.path.join(targetPath, "package.json");
    let pkg = null;

    if (this.fs.existsSync(pkgPath)) {
      try {
        pkg = JSON.parse(this.fs.readFileSync(pkgPath, "utf8"));
      } catch {
        /* invalid package.json */
      }
    }

    const hasLockfile = this.fs.existsSync(this.path.join(targetPath, "package-lock.json"));

    return {
      path: targetPath,
      packageName: pkg?.name || "unknown",
      packageVersion: pkg?.version || "unknown",
      hasPackageJson: !!pkg,
      hasLockfile,
      dependencies: Object.keys(pkg?.dependencies || {}).length,
      devDependencies: Object.keys(pkg?.devDependencies || {}).length,
    };
  }

  /* ---------- npm audit -------------------------------------------- */

  _runAudit(targetPath) {
    const result = this.spawnSync("npm", ["audit", "--json"], {
      cwd: targetPath,
      encoding: "utf8",
      maxBuffer: 50 * 1024 * 1024,
    });

    if (result.error) {
      return {
        success: false,
        error: result.error.message,
        exitCode: null,
        summary: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 },
        vulnerabilities: [],
      };
    }

    const output = (result.stdout?.trim().length > 0 ? result.stdout : result.stderr) || "";

    try {
      const json = JSON.parse(output);
      return this._parseAuditResult(json, result.status);
    } catch (e) {
      return {
        success: false,
        error: `Failed to parse audit output: ${e.message}`,
        exitCode: result.status,
        raw: output.substring(0, 1000),
        summary: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 },
        vulnerabilities: [],
      };
    }
  }

  _parseAuditResult(json, exitCode) {
    // ENOLOCK — no lockfile
    if (json.error?.code === "ENOLOCK") {
      return {
        success: false,
        error: 'No package-lock.json found. Run "npm install" in the target repo first.',
        errorCode: "ENOLOCK",
        exitCode,
        summary: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 },
        vulnerabilities: [],
      };
    }

    // npm v7+ (auditReportVersion 2)
    if (json.auditReportVersion === 2 || json.vulnerabilities) {
      return this._parseV2Audit(json, exitCode);
    }

    // npm v6
    if (json.advisories) {
      return this._parseV6Audit(json, exitCode);
    }

    // Metadata-only fallback
    const meta = json.metadata?.vulnerabilities || {};
    return {
      success: true,
      exitCode,
      summary: {
        info: meta.info || 0,
        low: meta.low || 0,
        moderate: meta.moderate || 0,
        high: meta.high || 0,
        critical: meta.critical || 0,
        total: meta.total || 0,
      },
      dependencies: json.metadata?.dependencies || {},
      vulnerabilities: [],
    };
  }

  _parseV2Audit(json, exitCode) {
    const vulns = [];
    const entries = json.vulnerabilities || {};

    for (const [name, data] of Object.entries(entries)) {
      const advisories = (data.via || []).filter((v) => typeof v === "object");
      const viaPackages = (data.via || []).filter((v) => typeof v === "string");

      if (advisories.length > 0) {
        for (const adv of advisories) {
          vulns.push({
            name,
            severity: data.severity || adv.severity || "unknown",
            title: adv.title || "Unknown vulnerability",
            url: adv.url || null,
            cwe: adv.cwe || [],
            cvss: adv.cvss || null,
            range: adv.range || data.range || "unknown",
            isDirect: data.isDirect || false,
            fixAvailable: this._normaliseFixAvailable(data.fixAvailable),
            effects: data.effects || [],
            viaPackages,
            source: adv.source || null,
          });
        }
      } else {
        vulns.push({
          name,
          severity: data.severity || "unknown",
          title: `Vulnerability via ${viaPackages.join(", ") || "unknown"}`,
          url: null,
          cwe: [],
          cvss: null,
          range: data.range || "unknown",
          isDirect: data.isDirect || false,
          fixAvailable: this._normaliseFixAvailable(data.fixAvailable),
          effects: data.effects || [],
          viaPackages,
          source: null,
        });
      }
    }

    const meta = json.metadata?.vulnerabilities || {};
    return {
      success: true,
      exitCode,
      summary: {
        info: meta.info || 0,
        low: meta.low || 0,
        moderate: meta.moderate || 0,
        high: meta.high || 0,
        critical: meta.critical || 0,
        total: meta.total || vulns.length,
      },
      dependencies: json.metadata?.dependencies || {},
      vulnerabilities: vulns.sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 5) - (SEVERITY_ORDER[b.severity] ?? 5)),
    };
  }

  _parseV6Audit(json, exitCode) {
    const vulns = [];
    for (const [, adv] of Object.entries(json.advisories || {})) {
      vulns.push({
        name: adv.module_name || "unknown",
        severity: adv.severity || "unknown",
        title: adv.title || "Unknown vulnerability",
        url: adv.url || null,
        cwe: adv.cwe ? [adv.cwe] : [],
        cvss: adv.cvss || null,
        range: adv.vulnerable_versions || "unknown",
        patchedVersions: adv.patched_versions || "unknown",
        isDirect: false,
        fixAvailable: { available: false },
        effects: [],
        viaPackages: [],
        source: adv.id || null,
      });
    }

    const meta = json.metadata?.vulnerabilities || {};
    return {
      success: true,
      exitCode,
      summary: {
        info: meta.info || 0,
        low: meta.low || 0,
        moderate: meta.moderate || 0,
        high: meta.high || 0,
        critical: meta.critical || 0,
        total: meta.total || vulns.length,
      },
      vulnerabilities: vulns.sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 5) - (SEVERITY_ORDER[b.severity] ?? 5)),
    };
  }

  _normaliseFixAvailable(fix) {
    if (typeof fix === "boolean") return { available: fix };
    if (typeof fix === "object" && fix !== null) {
      return {
        available: true,
        name: fix.name,
        version: fix.version,
        isSemVerMajor: fix.isSemVerMajor || false,
      };
    }
    return { available: false };
  }

  /* ---------- Security score ---------------------------------------- */

  computeSecurityScore(audit, outdated) {
    let points = 100;

    if (audit.summary) {
      points -= audit.summary.critical * 25;
      points -= audit.summary.high * 15;
      points -= audit.summary.moderate * 5;
      points -= audit.summary.low * 1;
    }

    if (outdated?.packages) {
      const majorOutdated = outdated.packages.filter((p) => p.latest.split(".")[0] !== p.current.split(".")[0]).length;
      points -= majorOutdated * 3;
      points -= (outdated.packages.length - majorOutdated) * 1;
    }

    if (audit.error) points -= 10;

    const value = Math.max(0, Math.min(100, points));
    let grade, label, color;

    if (value >= 90) {
      grade = "A";
      label = "Excellent";
      color = "#22c55e";
    } else if (value >= 75) {
      grade = "B";
      label = "Good";
      color = "#3b82f6";
    } else if (value >= 60) {
      grade = "C";
      label = "Fair";
      color = "#eab308";
    } else if (value >= 40) {
      grade = "D";
      label = "Poor";
      color = "#f97316";
    } else {
      grade = "F";
      label = "Critical";
      color = "#ef4444";
    }

    const fixableCount = (audit.vulnerabilities || []).filter((v) => v.fixAvailable?.available).length;
    const totalVulns = audit.summary?.total || 0;

    return { value, grade, label, color, fixableCount, totalVulns };
  }

  /* ---------- OWASP Top 10 Impact Analysis -------------------------- */

  computeOwaspImpact(vulnerabilities) {
    const counts = {};
    for (const cat of OWASP_CATEGORIES) {
      counts[cat.id] = { critical: 0, high: 0, moderate: 0, low: 0, packages: [] };
    }
    for (const v of vulnerabilities) {
      let mapped = false;
      for (const cwe of v.cwe || []) {
        const owaspId = CWE_TO_OWASP[cwe];
        if (owaspId && counts[owaspId]) {
          counts[owaspId][v.severity] = (counts[owaspId][v.severity] || 0) + 1;
          counts[owaspId].packages.push(v.name);
          mapped = true;
        }
      }
      // Unmapped vulns with an available fix go to A06 (Vulnerable & Outdated Components)
      if (!mapped && v.fixAvailable && v.fixAvailable.available) {
        counts["A06"][v.severity] = (counts["A06"][v.severity] || 0) + 1;
        counts["A06"].packages.push(v.name);
      }
    }
    return OWASP_CATEGORIES.map((cat) => {
      const c = counts[cat.id];
      const total = c.critical + c.high + c.moderate + c.low;
      return {
        ...cat,
        count: total,
        critical: c.critical,
        high: c.high,
        moderate: c.moderate,
        low: c.low,
        packages: [...new Set(c.packages)],
        affected: total > 0,
      };
    });
  }

  /* ---------- Supply Chain Risk ------------------------------------- */

  computeSupplyChainRisk(vulnerabilities, dependencies) {
    const direct = vulnerabilities.filter((v) => v.isDirect);
    const transitive = vulnerabilities.filter((v) => !v.isDirect);
    const blastMap = {};
    for (const v of vulnerabilities) {
      if (!blastMap[v.name]) {
        blastMap[v.name] = { name: v.name, affects: 0, severity: v.severity, isDirect: v.isDirect };
      }
      blastMap[v.name].affects += (v.effects || []).length;
    }
    const topRiskPackages = Object.values(blastMap)
      .sort((a, b) => b.affects - a.affects || (SEVERITY_ORDER[a.severity] ?? 5) - (SEVERITY_ORDER[b.severity] ?? 5))
      .slice(0, 5);
    return {
      directCount: direct.length,
      transitiveCount: transitive.length,
      directPct: vulnerabilities.length > 0 ? Math.round((direct.length / vulnerabilities.length) * 100) : 0,
      criticalTransitive: transitive.filter((v) => v.severity === "critical" || v.severity === "high").length,
      topRiskPackages,
      prodDependencies: dependencies.prod || 0,
      devDependencies: dependencies.dev || 0,
      totalDependencies: (dependencies.prod || 0) + (dependencies.dev || 0) + (dependencies.optional || 0),
    };
  }

  /* ---------- Compliance Posture ------------------------------------ */

  computeCompliancePosture(owaspImpact) {
    const affectedIds = new Set(owaspImpact.filter((o) => o.affected).map((o) => o.id));
    return Object.entries(COMPLIANCE_FRAMEWORKS).map(([key, fw]) => {
      const impacted = fw.owaspIds.filter((id) => affectedIds.has(id));
      const passed = fw.owaspIds.length - impacted.length;
      const riskLevel = impacted.length === 0 ? "pass" : impacted.length <= 2 ? "warn" : "fail";
      return {
        key,
        name: fw.name,
        icon: fw.icon,
        color: fw.color,
        totalControls: fw.owaspIds.length,
        passedControls: passed,
        impactedControls: impacted.length,
        riskLevel,
        affectedControlNames: impacted.map((id) => fw.controls[id]).filter(Boolean),
      };
    });
  }

  /* ---------- CVSS Risk Matrix -------------------------------------- */

  computeRiskMatrix(vulnerabilities) {
    const withCvss = vulnerabilities.filter((v) => v.cvss && v.cvss.score > 0 && v.cvss.vectorString);
    const byVector = { N: 0, A: 0, L: 0, P: 0 };
    let networkNoAuthLow = 0;
    let noAuth = 0;
    let noUI = 0;
    for (const v of withCvss) {
      const p = parseCvssVector(v.cvss.vectorString);
      if (p) {
        const av = p.attackVector.code || "N";
        byVector[av] = (byVector[av] || 0) + 1;
        if (p.privilegesRequired.code === "N") noAuth++;
        if (p.userInteraction.code === "N") noUI++;
        if (av === "N" && p.attackComplexity.code === "L" && p.privilegesRequired.code === "N") networkNoAuthLow++;
      }
    }
    const scores = withCvss.map((v) => v.cvss.score).filter((s) => s > 0);
    const avgScore = scores.length > 0 ? parseFloat((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)) : 0;
    const maxScore = scores.length > 0 ? parseFloat(Math.max(...scores).toFixed(1)) : 0;
    return {
      totalWithCvss: withCvss.length,
      avgScore,
      maxScore,
      networkExploitable: networkNoAuthLow,
      noAuthRequired: noAuth,
      noUserInteraction: noUI,
      byVector: {
        network: byVector.N || 0,
        adjacent: byVector.A || 0,
        local: byVector.L || 0,
        physical: byVector.P || 0,
      },
    };
  }

  /* ---------- License Audit ----------------------------------------- */

  _runLicenseAudit(targetPath) {
    const PERMISSIVE = new Set(["MIT", "ISC", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "CC0-1.0", "Unlicense", "0BSD", "BSD", "Apache 2.0", "Artistic-2.0", "WTFPL", "BlueOak-1.0.0"]);
    const COPYLEFT = new Set(["GPL-2.0", "GPL-3.0", "LGPL-2.0", "LGPL-2.1", "LGPL-3.0", "AGPL-3.0", "GPL-2.0-only", "GPL-3.0-only", "GPL-2.0-or-later", "GPL-3.0-or-later", "LGPL", "GPL", "AGPL"]);
    const result = this.spawnSync("npm", ["ls", "--json", "--depth=0"], {
      cwd: targetPath,
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
    });
    try {
      const json = JSON.parse(result.stdout || "{}");
      const deps = json.dependencies || {};
      const items = [];
      for (const [name, data] of Object.entries(deps)) {
        const license = data.license || "unknown";
        const licType = PERMISSIVE.has(license) ? "permissive" : COPYLEFT.has(license) ? "copyleft" : license === "unknown" || license === "" ? "unknown" : "other";
        items.push({ name, version: data.version || "?", license, licType });
      }
      const permissive = items.filter((i) => i.licType === "permissive").length;
      const copyleft = items.filter((i) => i.licType === "copyleft").length;
      const unknown = items.filter((i) => i.licType === "unknown").length;
      const other = items.filter((i) => i.licType === "other").length;
      return {
        success: true,
        total: items.length,
        permissive,
        copyleft,
        unknown,
        other,
        riskLevel: copyleft > 0 ? "high" : unknown > 3 ? "medium" : "low",
        copyleftPackages: items.filter((i) => i.licType === "copyleft").map((i) => ({ name: i.name, license: i.license })),
        unknownPackages: items
          .filter((i) => i.licType === "unknown")
          .slice(0, 5)
          .map((i) => i.name),
      };
    } catch {
      return { success: false, total: 0, permissive: 0, copyleft: 0, unknown: 0, other: 0, riskLevel: "unknown" };
    }
  }

  /* ---------- npm outdated ----------------------------------------- */

  _runOutdated(targetPath) {
    const result = this.spawnSync("npm", ["outdated", "--json"], {
      cwd: targetPath,
      encoding: "utf8",
    });

    if (result.error) {
      return { success: false, error: result.error.message, packages: [] };
    }

    const output = result.stdout?.trim() || "{}";
    try {
      const json = JSON.parse(output);
      const packages = Object.entries(json).map(([name, data]) => ({
        name,
        current: data.current || "N/A",
        wanted: data.wanted || "N/A",
        latest: data.latest || "N/A",
        type: data.type || "dependencies",
        homepage: data.homepage || null,
      }));
      return { success: true, packages, totalOutdated: packages.length };
    } catch (e) {
      return { success: false, error: e.message, packages: [] };
    }
  }
}

module.exports = { Scanner, OWASP_CATEGORIES, CWE_TO_OWASP, COMPLIANCE_FRAMEWORKS, parseCvssVector };
