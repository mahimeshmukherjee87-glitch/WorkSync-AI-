import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const severities = ['critical', 'high', 'moderate', 'low', 'info'];
const blockingSeverities = ['critical', 'high'];

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function auditError(message) {
  throw new Error(message);
}

export function parseAuditResult(result, label) {
  if (!isRecord(result)) auditError(`${label} audit did not return a process result.`);
  if (result.error) {
    const code = result.error.code ?? 'unknown';
    auditError(`${label} npm audit could not start (code: ${code}).`);
  }
  if (result.signal || ![0, 1].includes(result.status)) {
    auditError(`${label} npm audit could not retrieve a complete report.`);
  }

  let report;
  try {
    report = JSON.parse(result.stdout ?? '');
  } catch {
    auditError(`${label} npm audit did not return readable JSON; dependency status is unknown.`);
  }

  if (!isRecord(report)) auditError(`${label} npm audit returned an invalid report.`);
  if (report.error) {
    const code = report.error.code ?? 'unknown';
    auditError(`${label} npm audit could not retrieve advisory data (code: ${code}).`);
  }
  if (!isRecord(report.vulnerabilities) || !isRecord(report.metadata?.vulnerabilities)) {
    auditError(`${label} npm audit returned an incomplete report; dependency status is unknown.`);
  }

  const counts = report.metadata.vulnerabilities;
  for (const severity of severities) {
    if (severity === 'info' && counts[severity] === undefined) continue;
    if (!Number.isInteger(counts[severity]) || counts[severity] < 0) {
      auditError(`${label} npm audit returned invalid ${severity} vulnerability counts.`);
    }
  }

  for (const [name, vulnerability] of Object.entries(report.vulnerabilities)) {
    if (
      !name ||
      !isRecord(vulnerability) ||
      (vulnerability.name !== undefined && vulnerability.name !== name) ||
      !severities.includes(vulnerability.severity) ||
      !Array.isArray(vulnerability.via) ||
      vulnerability.via.length === 0 ||
      !vulnerability.via.every(
        (advisory) => (typeof advisory === 'string' && advisory.length > 0) || isRecord(advisory),
      ) ||
      !Array.isArray(vulnerability.nodes) ||
      vulnerability.nodes.length === 0 ||
      !vulnerability.nodes.every((node) => typeof node === 'string' && node.length > 0)
    ) {
      auditError(`${label} npm audit returned invalid advisory data for a dependency.`);
    }
  }

  const reportsSevereFindings = Object.values(report.vulnerabilities).some((vulnerability) =>
    blockingSeverities.includes(vulnerability.severity),
  );
  const reportsSevereCounts = blockingSeverities.some((severity) => counts[severity] > 0);
  if (reportsSevereFindings !== reportsSevereCounts) {
    auditError(`${label} npm audit returned inconsistent high/critical advisory data.`);
  }

  return report;
}

export function classifyReports(fullReport, productionReport) {
  const full = fullReport.vulnerabilities;
  const production = productionReport.vulnerabilities;
  for (const name of Object.keys(production)) {
    if (!full[name]) {
      auditError('Production-only audit findings were missing from the full dependency report.');
    }
  }
  const developmentOnly = Object.entries(full).filter(([name]) => !production[name]);
  const presentInBoth = Object.keys(full).filter((name) => production[name]);
  const developmentOnlyNodes = Object.entries(full).flatMap(([name, vulnerability]) => {
    const productionNodes = new Set(production[name]?.nodes ?? []);
    const nodes = vulnerability.nodes.filter((node) => !productionNodes.has(node));
    return production[name] && nodes.length > 0
      ? [{ name, severity: vulnerability.severity, nodes }]
      : [];
  });
  const blockingCount = blockingSeverities.reduce(
    (total, severity) => total + productionReport.metadata.vulnerabilities[severity],
    0,
  );

  return { developmentOnly, developmentOnlyNodes, presentInBoth, blockingCount };
}

function formatCounts(counts) {
  return (
    severities
      .filter((severity) => (counts[severity] ?? 0) > 0)
      .map((severity) => `${severity}: ${counts[severity]}`)
      .join(', ') || 'none'
  );
}

function formatPackages(entries) {
  return entries.map(([name, vulnerability]) => `${name} (${vulnerability.severity})`).join(', ');
}

export function runAudit({
  npmCli = process.env.npm_execpath,
  execute = spawnSync,
  logger = console,
} = {}) {
  if (!npmCli) {
    logger.error('Run this check through npm: npm run audit:dependencies.');
    return 2;
  }

  try {
    const run = (args, label) => {
      const result = execute(process.execPath, [npmCli, 'audit', ...args, '--json'], {
        encoding: 'utf8',
        windowsHide: true,
      });
      return parseAuditResult(result, label);
    };

    const fullReport = run([], 'Full dependency tree');
    const productionReport = run(['--omit=dev'], 'Production-only');
    const { developmentOnly, developmentOnlyNodes, presentInBoth, blockingCount } = classifyReports(
      fullReport,
      productionReport,
    );

    logger.log('Dependency audit findings:');
    logger.log(
      `  Production policy (--omit=dev): ${formatCounts(productionReport.metadata.vulnerabilities)}`,
    );
    logger.log(`  Full dependency tree: ${formatCounts(fullReport.metadata.vulnerabilities)}`);
    if (presentInBoth.length > 0) {
      logger.log(
        `  Also present in the full tree (counted as production findings): ${presentInBoth.join(', ')}`,
      );
    }
    if (developmentOnly.length > 0) {
      logger.log(`  Development-only dependency entries: ${formatPackages(developmentOnly)}`);
    } else {
      logger.log('  Development-only dependency entries: none');
    }
    if (developmentOnlyNodes.length > 0) {
      logger.log(
        `  Additional development-only installed paths: ${developmentOnlyNodes
          .map(({ name, severity, nodes }) => `${name} (${severity}): ${nodes.join(', ')}`)
          .join('; ')}`,
      );
    }

    if (blockingCount > 0) {
      logger.error(
        'Dependency audit policy failed: high or critical production vulnerabilities block delivery.',
      );
      return 1;
    }

    logger.log('Dependency audit policy passed: no high or critical production vulnerabilities.');
    return 0;
  } catch (error) {
    logger.error(error instanceof Error ? error.message : 'Dependency audit failed closed.');
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = runAudit();
}
