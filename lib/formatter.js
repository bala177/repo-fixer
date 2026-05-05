const chalk = require("chalk");
const Table = require("cli-table3");
const { version: VERSION } = require("../package.json");

/* ------------------------------------------------------------------ */
/*  Severity theming                                                   */
/* ------------------------------------------------------------------ */

const SEV = {
  critical: { color: chalk.redBright.bold, bg: chalk.bgRedBright.white.bold, icon: "🔴", label: "CRITICAL" },
  high: { color: chalk.hex("#FF8C00").bold, bg: chalk.bgHex("#FF8C00").white.bold, icon: "🟠", label: "HIGH" },
  moderate: { color: chalk.yellow.bold, bg: chalk.bgYellow.black.bold, icon: "🟡", label: "MODERATE" },
  low: { color: chalk.green, bg: chalk.bgGreen.black, icon: "🟢", label: "LOW" },
  info: { color: chalk.blue, bg: chalk.bgBlue.white, icon: "🔵", label: "INFO" },
};

function sevStyle(severity) {
  return SEV[severity] || { color: chalk.white, bg: chalk.bgWhite.black, icon: "⚪", label: severity?.toUpperCase() || "UNKNOWN" };
}

/* ------------------------------------------------------------------ */
/*  Banner                                                             */
/* ------------------------------------------------------------------ */

function printBanner() {
  console.log("");
  console.log(chalk.cyan.bold("  ┌─────────────────────────────────────────┐"));
  console.log(chalk.cyan.bold(`  │   🔧  repo-fixer-agent  v${VERSION.padEnd(14)}  │`));
  console.log(chalk.cyan.bold("  │   Repository Security Scanner & Fixer   │"));
  console.log(chalk.cyan.bold("  └─────────────────────────────────────────┘"));
  console.log("");
}

/* ------------------------------------------------------------------ */
/*  Target info                                                        */
/* ------------------------------------------------------------------ */

function printTargetInfo(target) {
  console.log(chalk.bold.underline("📁 Target"));
  console.log(`   Path         : ${chalk.white(target.path)}`);
  console.log(`   Package      : ${chalk.white(target.packageName)}@${chalk.cyan(target.packageVersion)}`);
  console.log(`   package.json : ${target.hasPackageJson ? chalk.green("✔ found") : chalk.red("✘ missing")}`);
  console.log(`   Lockfile     : ${target.hasLockfile ? chalk.green("✔ found") : chalk.yellow("⚠ missing")}`);
  console.log(`   Dependencies : ${target.dependencies} prod  ·  ${target.devDependencies} dev`);
  console.log("");
}

/* ------------------------------------------------------------------ */
/*  Summary cards                                                      */
/* ------------------------------------------------------------------ */

function printSummary(summary) {
  console.log(chalk.bold.underline("📊 Vulnerability Summary"));
  console.log("");

  const table = new Table({
    head: ["Critical", "High", "Moderate", "Low", "Info", "Total"].map((h) => chalk.white.bold(h)),
    colAligns: ["center", "center", "center", "center", "center", "center"],
    style: { head: [], border: ["grey"] },
  });

  table.push([SEV.critical.color(String(summary.critical)), SEV.high.color(String(summary.high)), SEV.moderate.color(String(summary.moderate)), SEV.low.color(String(summary.low)), SEV.info.color(String(summary.info)), chalk.bold.white(String(summary.total))]);

  console.log(table.toString());
  console.log("");
}

/* ------------------------------------------------------------------ */
/*  Vulnerability list                                                 */
/* ------------------------------------------------------------------ */

function printVulnerabilities(vulnerabilities) {
  if (!vulnerabilities || vulnerabilities.length === 0) {
    console.log(chalk.green.bold("  ✅ No vulnerabilities found!\n"));
    return;
  }

  console.log(chalk.bold.underline("🛡️  Vulnerability Details"));
  console.log("");

  const table = new Table({
    head: ["#", "Severity", "Package", "Title", "Fix?"].map((h) => chalk.white.bold(h)),
    colWidths: [5, 12, 22, 40, 8],
    wordWrap: true,
    style: { head: [], border: ["grey"] },
  });

  vulnerabilities.forEach((v, i) => {
    const s = sevStyle(v.severity);
    table.push([String(i + 1), `${s.icon} ${s.color(s.label)}`, chalk.white(v.name), v.title + (v.url ? `\n${chalk.dim(v.url)}` : ""), v.fixAvailable?.available ? chalk.green("✔") : chalk.red("✘")]);
  });

  console.log(table.toString());
  console.log("");

  // Expanded detail for each vulnerability
  vulnerabilities.forEach((v, i) => {
    const s = sevStyle(v.severity);
    console.log(`  ${chalk.dim(`[${i + 1}]`)} ${s.icon} ${s.color(v.name)} — ${chalk.white(v.title)}`);
    if (v.range) console.log(`      Range      : ${chalk.dim(v.range)}`);
    if (v.cwe?.length) console.log(`      CWE        : ${chalk.dim(v.cwe.join(", "))}`);
    if (v.cvss?.score) console.log(`      CVSS       : ${chalk.dim(v.cvss.score)} ${chalk.dim(v.cvss.vectorString || "")}`);
    if (v.url) console.log(`      Advisory   : ${chalk.dim.underline(v.url)}`);
    if (v.isDirect) console.log(`      Direct dep : ${chalk.yellow("yes")}`);
    if (v.effects?.length) console.log(`      Affects    : ${chalk.dim(v.effects.join(", "))}`);
    if (v.fixAvailable?.available) {
      const fix = v.fixAvailable;
      const label = fix.name ? `${fix.name}@${fix.version}${fix.isSemVerMajor ? chalk.yellow(" (breaking)") : ""}` : "available";
      console.log(`      Fix        : ${chalk.green(label)}`);
    }
    console.log("");
  });
}

/* ------------------------------------------------------------------ */
/*  Outdated packages                                                  */
/* ------------------------------------------------------------------ */

function printOutdated(outdated) {
  if (!outdated?.success || outdated.packages.length === 0) {
    console.log(chalk.green("  📦 All packages are up to date!\n"));
    return;
  }

  console.log(chalk.bold.underline("📦 Outdated Packages"));
  console.log("");

  const table = new Table({
    head: ["Package", "Current", "Wanted", "Latest", "Type"].map((h) => chalk.white.bold(h)),
    style: { head: [], border: ["grey"] },
  });

  for (const pkg of outdated.packages) {
    const isMajor = pkg.latest.split(".")[0] !== pkg.current.split(".")[0];
    table.push([chalk.white(pkg.name), chalk.red(pkg.current), chalk.yellow(pkg.wanted), isMajor ? chalk.magenta.bold(pkg.latest) : chalk.green(pkg.latest), chalk.dim(pkg.type)]);
  }

  console.log(table.toString());
  console.log("");
}

/* ------------------------------------------------------------------ */
/*  Errors / warnings                                                  */
/* ------------------------------------------------------------------ */

function printError(message) {
  console.log(chalk.red.bold(`  ✘ Error: ${message}`));
  console.log("");
}

function printWarning(message) {
  console.log(chalk.yellow(`  ⚠ ${message}`));
}

function printSuccess(message) {
  console.log(chalk.green.bold(`  ✔ ${message}`));
  console.log("");
}

function printInfo(message) {
  console.log(chalk.cyan(`  ℹ ${message}`));
}

/* ------------------------------------------------------------------ */
/*  Full scan output                                                   */
/* ------------------------------------------------------------------ */

function printFullReport(report) {
  printBanner();
  printTargetInfo(report.target);

  if (report.audit.error) {
    printError(report.audit.error);
    if (report.audit.errorCode === "ENOLOCK") {
      printInfo('Run "npm install" in the target repo to generate a lockfile, then scan again.');
    }
  } else {
    printSummary(report.audit.summary);
    printVulnerabilities(report.audit.vulnerabilities);
  }

  printOutdated(report.outdated);

  console.log(chalk.dim(`  Report saved at ${new Date().toISOString()}`));
  console.log("");
}

/* ------------------------------------------------------------------ */
/*  Help                                                               */
/* ------------------------------------------------------------------ */

function printHelp() {
  printBanner();
  console.log(chalk.bold("USAGE"));
  console.log(`  ${chalk.cyan("repo-fixer-agent")} ${chalk.dim("<command>")} ${chalk.dim("[options]")} ${chalk.dim("<path>")}`);
  console.log("");
  console.log(chalk.bold("COMMANDS"));
  console.log(`  ${chalk.cyan("scan")}  ${chalk.dim("<path>")}            Scan a repository for vulnerabilities`);
  console.log(`  ${chalk.cyan("fix")}   ${chalk.dim("<path>")}            Auto-fix vulnerabilities (npm audit fix)`);
  console.log(`  ${chalk.cyan("serve")} ${chalk.dim("[--port N]")}        Start the web dashboard (default: 3000)`);
  console.log("");
  console.log(chalk.bold("OPTIONS"));
  console.log(`  ${chalk.cyan("--help, -h")}                Show this help`);
  console.log(`  ${chalk.cyan("--version, -v")}             Show version`);
  console.log(`  ${chalk.cyan("--force")}                   Force fixes (may include breaking changes)`);
  console.log(`  ${chalk.cyan("--port, -p")} ${chalk.dim("<number>")}      Port for web dashboard`);
  console.log("");
  console.log(chalk.bold("EXAMPLES"));
  console.log(chalk.dim("  # Scan current directory"));
  console.log(`  $ repo-fixer-agent scan .`);
  console.log("");
  console.log(chalk.dim("  # Scan another project"));
  console.log(`  $ repo-fixer-agent scan /path/to/project`);
  console.log("");
  console.log(chalk.dim("  # Auto-fix vulnerabilities"));
  console.log(`  $ repo-fixer-agent fix /path/to/project`);
  console.log("");
  console.log(chalk.dim("  # Launch web dashboard"));
  console.log(`  $ repo-fixer-agent serve --port 8080`);
  console.log("");
}

module.exports = {
  printBanner,
  printTargetInfo,
  printSummary,
  printVulnerabilities,
  printOutdated,
  printError,
  printWarning,
  printSuccess,
  printInfo,
  printFullReport,
  printHelp,
  sevStyle,
};
