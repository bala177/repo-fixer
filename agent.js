#!/usr/bin/env node

const path = require("node:path");
const { Scanner } = require("./lib/scanner");
const fmt = require("./lib/formatter");
const { version: VERSION } = require("./package.json");

/* ------------------------------------------------------------------ */
/*  Argument parsing                                                   */
/* ------------------------------------------------------------------ */

function parseArgs(argv) {
  const args = {
    command: null,
    target: null,
    port: 3500,
    force: false,
    help: false,
    version: false,
  };

  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      args.help = true;
      continue;
    }
    if (a === "--version" || a === "-v") {
      args.version = true;
      continue;
    }
    if (a === "--force") {
      args.force = true;
      continue;
    }
    if ((a === "--port" || a === "-p") && argv[i + 1]) {
      args.port = parseInt(argv[++i], 10) || 3500;
      continue;
    }
    rest.push(a);
  }

  // First positional = command or target
  if (rest.length > 0) {
    if (["scan", "fix", "serve"].includes(rest[0])) {
      args.command = rest[0];
      if (rest[1]) args.target = rest[1];
    } else {
      // Backwards compatible: treat bare path as "scan <path>"
      args.command = "scan";
      args.target = rest[0];
    }
  }

  return args;
}

/* ------------------------------------------------------------------ */
/*  Commands                                                           */
/* ------------------------------------------------------------------ */

function cmdScan(target, opts = {}) {
  const scanner = new Scanner(opts);
  const reportsDir = path.join(opts.cwd || process.cwd(), "reports");

  console.log("");
  fmt.printInfo(`Scanning ${path.resolve(target)} …`);
  console.log("");

  let report;
  try {
    report = scanner.scan(target);
  } catch (e) {
    fmt.printError(e.message);
    return 1;
  }

  const savedPath = scanner.saveReport(report, reportsDir);
  fmt.printFullReport(report);
  fmt.printSuccess(`Report saved → ${savedPath}`);

  // Exit code based on severity
  if (report.audit.summary) {
    if (report.audit.summary.critical > 0) return 2;
    if (report.audit.summary.high > 0) return 1;
  }
  return 0;
}

function cmdFix(target, force = false, opts = {}) {
  const scanner = new Scanner(opts);
  const reportsDir = path.join(opts.cwd || process.cwd(), "reports");

  fmt.printBanner();
  fmt.printInfo(`Fixing vulnerabilities in ${path.resolve(target)} ${force ? "(force mode)" : ""}…`);
  console.log("");

  const fixResult = scanner.fix(target, force);
  if (!fixResult.success) {
    fmt.printError(fixResult.error || `Fix failed with exit code ${fixResult.exitCode}`);
    if (fixResult.stderr) {
      console.log(fixResult.stderr.substring(0, 500));
    }
  } else {
    fmt.printSuccess("npm audit fix completed.");
  }

  // Re-scan after fix
  fmt.printInfo("Re-scanning to verify …");
  console.log("");

  let report;
  try {
    report = scanner.scan(target);
  } catch (e) {
    fmt.printError(e.message);
    return 1;
  }

  scanner.saveReport(report, reportsDir);
  fmt.printFullReport(report);
  return 0;
}

function cmdServe(port) {
  // Lazy-load server to avoid requiring express for CLI-only usage
  const { startServer } = require("./server");
  startServer(port);
  return -1; // signal: do not exit
}

/* ------------------------------------------------------------------ */
/*  Main                                                               */
/* ------------------------------------------------------------------ */

function main(argv, opts = {}) {
  const args = parseArgs(argv);

  if (args.help) {
    fmt.printHelp();
    return 0;
  }

  if (args.version) {
    console.log(VERSION);
    return 0;
  }

  if (!args.command) {
    fmt.printHelp();
    fmt.printWarning("No command provided. See usage above.");
    return 1;
  }

  if (args.command === "serve") {
    return cmdServe(args.port);
  }

  if (!args.target) {
    fmt.printError(`The "${args.command}" command requires a <path> argument.`);
    return 1;
  }

  if (args.command === "scan") {
    return cmdScan(args.target, opts);
  }

  if (args.command === "fix") {
    return cmdFix(args.target, args.force, opts);
  }

  fmt.printError(`Unknown command: ${args.command}`);
  return 1;
}

/* ------------------------------------------------------------------ */
/*  Entry point                                                        */
/* ------------------------------------------------------------------ */

if (require.main === module) {
  const exitCode = main(process.argv.slice(2));
  if (exitCode >= 0) process.exitCode = exitCode;
}

module.exports = { main, parseArgs };
